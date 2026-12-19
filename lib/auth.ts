// Autenticação própria do AXO CRM: só entra quem está ativo na tabela `users`, sem cadastro aberto.
// Substitui os cabeçalhos da hospedagem (app/chatgpt-auth.ts), que aceitavam
// qualquer visitante numa instalação independente.
import { env } from "cloudflare:workers";
import { db } from "./d1";

export const COOKIE = "nexo_sessao";
/* As duas vidas de uma sessão, e a diferença está em `sessions.persistente`.

   LONGA e DESLIZANTE, quando a pessoa marca "manter conectado": 90 dias, e
   cada uso empurra o vencimento para 90 dias à frente. Ou seja, ela não expira
   em 90 dias — ela expira depois de 90 dias SEM ABRIR, que é o que faz o CRM
   no celular não pedir senha toda semana.

   CURTA, quando não marca: 12 horas no banco, e o cookie sai SEM `Max-Age`,
   então o navegador o joga fora ao fechar. Os dois freios existem porque um
   sozinho não basta: sem o do banco, um cookie copiado valeria para sempre;
   sem o do navegador, a sessão sobreviveria a fechar o app num computador
   compartilhado. */
const SESSAO_LONGA_DIAS = 90;
const SESSAO_CURTA_HORAS = 12;
const INVITE_HOURS = 72;
const RESET_HOURS = 2;
/**
 * O Workers recusa PBKDF2 acima de 100.000 iterações ("iteration counts above
 * 100000 are not supported"). O número era 600.000 (OWASP 2023) e funcionava na
 * máquina; publicado, derrubava TODO MUNDO — não dava para criar senha nem
 * entrar. 100.000 é o teto da plataforma e continua sendo um número sério.
 *
 * As iterações são gravadas junto do hash, então senha antiga continua sendo
 * conferida com o número dela — desde que caiba no teto.
 */
const PBKDF2_ITERATIONS = 100_000;
export const PBKDF2_TETO = 100_000;
const MAX_FAILURES = 5;
const LOCK_WINDOW_MIN = 15;

export type Role = "admin" | "member";
export type AuthUser = { id: string; email: string; name: string; role: Role; active: boolean };

export const normalizeEmail = (v: unknown) => String(v ?? "").trim().toLowerCase();

/**
 * A semente de contas: quem tem de existir na tabela `users` para a porta abrir
 * na primeira vez. Vem do segredo `EQUIPE_SEMENTE_JSON`, e não do código, para
 * o e-mail de ninguém morar no repositório:
 *
 *   [{"email":"dono@empresa.com","name":"Nome","role":"admin"}, ...]
 *
 * Sem o segredo a lista é vazia e nada é semeado — quem entra continua sendo
 * quem está ativo no banco (`isAllowed`). Gente nova entra pela tela Equipe.
 */
export function semente(): { email: string; name: string; role: Role }[] {
  const bruto = (env as unknown as Record<string, string | undefined>).EQUIPE_SEMENTE_JSON;
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto) as { email?: unknown; name?: unknown; role?: unknown }[];
    return (Array.isArray(lista) ? lista : [])
      .map((u) => ({ email: normalizeEmail(u.email), name: String(u.name ?? "").trim(), role: (u.role === "admin" ? "admin" : "member") as Role }))
      .filter((u) => u.email.includes("@") && u.name);
  } catch {
    console.error("EQUIPE_SEMENTE_JSON não é JSON válido; nenhuma conta semeada.");
    return [];
  }
}
/**
 * Quem entra é quem está cadastrado e ativo no banco, não uma lista no código.
 *
 * A lista acima continua existindo só como semente da primeira abertura: com
 * ela no comando, cada pessoa nova no time exigia editar este arquivo e
 * recompilar, e desativar alguém no banco não bastava para fechar a porta.
 */
export async function isAllowed(email: string) {
  const row = await db().prepare("SELECT 1 AS ok FROM users WHERE email = ? AND active = 1")
    .bind(normalizeEmail(email)).first<{ ok: number }>();
  return !!row;
}

/** Cadastra uma pessoa e devolve o id. Sem senha: ela cria a dela pelo convite. */
/**
 * Cria (ou reativa) a conta de acesso.
 *
 * `idDesejado` existe para quem JÁ é da equipe no documento do CRM e nunca
 * teve login: a conta tem de nascer com o MESMO id do cadastro, senão a
 * pessoa vira duas — uma com a agenda, os leads e as vendas de sempre, e
 * outra, vazia, com o acesso. Quem é novo de verdade não passa id e ganha um.
 */
export async function criarUsuario(email: string, name: string, admin: boolean, idDesejado?: string) {
  const id = idDesejado || crypto.randomUUID();
  await db().prepare(
    "INSERT INTO users (id,email,name,role,active,created_at,updated_at) VALUES (?,?,?,?,1,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name, role=excluded.role, active=1, updated_at=excluded.updated_at",
  ).bind(id, normalizeEmail(email), name, admin ? "admin" : "member", now(), now()).run();
  const row = await db().prepare("SELECT id FROM users WHERE email = ?").bind(normalizeEmail(email)).first<{ id: string }>();
  return row?.id ?? id;
}
const now = () => new Date().toISOString();
const plus = (ms: number) => new Date(Date.now() + ms).toISOString();

const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const hex = (b: Uint8Array | ArrayBuffer) => [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, "0")).join("");

export async function sha256(value: string) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

// ---------------------------------------------------------------------------
// Senha
// ---------------------------------------------------------------------------
async function pbkdf2(password: string, salt: string, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)), iterations },
    key, 256,
  );
  return b64(bits);
}

export async function hashPassword(password: string) {
  const salt = b64(bytes(16).buffer as ArrayBuffer);
  return { hash: await pbkdf2(password, salt, PBKDF2_ITERATIONS), salt, iterations: PBKDF2_ITERATIONS };
}

/**
 * `"incompativel"` é a senha gravada com mais iterações do que a plataforma
 * aceita conferir. Não é senha errada: é senha que este servidor não consegue
 * verificar, e a saída é redefinir pelo link. Quem chama tem de distinguir os
 * dois, senão a pessoa fica tentando a senha certa para sempre.
 */
export async function verifyPassword(password: string, hash: string, salt: string, iterations: number): Promise<boolean | "incompativel"> {
  if (iterations > PBKDF2_TETO) return "incompativel";
  const candidate = await pbkdf2(password, salt, iterations);
  // Comparação de tempo constante: o tamanho é fixo (32 bytes em base64).
  if (candidate.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= candidate.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}

export function passwordProblem(password: string): string | null {
  const v = String(password ?? "");
  if (v.length < 10) return "A senha precisa de pelo menos 10 caracteres.";
  if (v.length > 200) return "Senha muito longa.";
  if (!/[a-zA-Z]/.test(v) || !/[0-9]/.test(v)) return "Use letras e números na senha.";
  return null;
}

// ---------------------------------------------------------------------------
// Semeadura da primeira abertura, sem senha definida. Depois disso, quem manda
// é o cadastro no banco: ver criarUsuario e a tela Equipe.
// ---------------------------------------------------------------------------
/* Já garantido NESTE isolate.
   `ensureUsers` fazia três escritas no D1 a cada chamada — e, como ele era
   chamado por `authUser`, isso valia para TODA requisição do CRM: uns 360 ms
   de ida e volta e três linhas gravadas por clique, para reafirmar contas que
   já existem. O D1 cobra linha escrita, e foi escrita repetida assim que
   estourou o limite em 19/11.

   Uma vez por isolate basta: o worker vive minutos, as contas não somem no
   meio, e o login (que é quem precisa delas de fato) continua chamando. */
let garantido = false;

export async function ensureUsers() {
  if (garantido) return;
  garantido = true;
  /* As três de uma vez: uma ida ao banco em vez de três.
     O nome NÃO é reafirmado. A semente existe para garantir que a porta abre,
     não para renomear gente: quem manda no nome é a ficha da pessoa, por
     `member.save` e por `liberar-acesso`. Enquanto ele entrava no
     `DO UPDATE`, o literal daqui voltava a cada isolate — a conta do Kaio
     dizia "Carvalho" para a equipe inteira, e qualquer acerto era desfeito
     sozinho no próximo boot do worker. */
  const contas = semente();
  if (!contas.length) return;
  await db().batch(contas.map((u) => db().prepare(
    "INSERT INTO users (id,email,name,role,active,created_at,updated_at) VALUES (?,?,?,?,1,?,?) ON CONFLICT(email) DO UPDATE SET role=excluded.role, updated_at=excluded.updated_at",
  ).bind(crypto.randomUUID(), u.email, u.name, u.role, now(), now())));
}

export async function findUser(email: string) {
  return db().prepare("SELECT * FROM users WHERE email = ?").bind(normalizeEmail(email)).first<{
    id: string; email: string; name: string; role: Role; active: number;
    password_hash: string | null; password_salt: string | null; password_iterations: number | null;
  }>();
}

// ---------------------------------------------------------------------------
// Bloqueio por tentativa errada
// ---------------------------------------------------------------------------
export async function isLocked(email: string) {
  const since = plus(-LOCK_WINDOW_MIN * 60_000);
  const row = await db().prepare(
    "SELECT COUNT(*) AS n FROM login_attempts WHERE email = ? AND success = 0 AND at > ?",
  ).bind(normalizeEmail(email), since).first<{ n: number }>();
  return (row?.n ?? 0) >= MAX_FAILURES;
}

export async function recordAttempt(email: string, success: boolean) {
  await db().prepare("INSERT INTO login_attempts (id,email,success,at) VALUES (?,?,?,?)")
    .bind(crypto.randomUUID(), normalizeEmail(email), success ? 1 : 0, now()).run();
  // Acerto limpa o contador para não punir o próximo login.
  if (success) await db().prepare("DELETE FROM login_attempts WHERE email = ? AND success = 0").bind(normalizeEmail(email)).run();
}

// ---------------------------------------------------------------------------
// Sessão: cookie httpOnly + secure, 7 dias, só o hash do token no banco.
// ---------------------------------------------------------------------------
export async function createSession(userId: string, userAgent: string | null, manter = false) {
  const token = hex(bytes(32));
  const validade = manter ? SESSAO_LONGA_DIAS * 86_400_000 : SESSAO_CURTA_HORAS * 3_600_000;
  await db().prepare(
    "INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at,last_seen_at,user_agent,persistente) VALUES (?,?,?,?,?,?,?,?)",
  ).bind(crypto.randomUUID(), userId, await sha256(token), plus(validade), now(), now(), (userAgent || "").slice(0, 200), manter ? 1 : 0).run();
  await db().prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(now(), userId).run();
  return token;
}

export async function userFromRequest(request: Request): Promise<AuthUser | null> {
  const token = readCookie(request, COOKIE);
  if (!token) return null;
  const hash = await sha256(token);
  const agora = now();
  /* Ler a sessão e carimbar a presença numa ida só.
     Eram duas viagens ao D1 por requisição, e cada viagem custa uns 120 ms de
     latência — mais do que a consulta em si. O carimbo vai pelo `token_hash`,
     e não pelo id da linha, justamente para não depender do resultado da
     primeira consulta.

     O `WHERE last_seen_at <` continua: só carimba quando o carimbo está
     velho. Antes era uma gravação POR REQUISIÇÃO, e com a busca automática
     uma aba aberta o dia inteiro gastava quase 6.000 gravações só para dizer
     "ainda estou aqui". */
  const [leitura] = await db().batch([
    db().prepare(
      `SELECT u.id, u.email, u.name, u.role, u.active FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
    ).bind(hash, agora),
    /* O carimbo de presença leva o VENCIMENTO junto, e só para a sessão
       persistente: é isto que a faz deslizar. Vai no mesmo UPDATE que já
       existia, e sob a mesma condição dos 5 minutos — então não custa nenhuma
       gravação a mais no D1, que é o que derrubou o CRM em 19/11. */
    db().prepare(
      `UPDATE sessions
          SET last_seen_at = ?,
              expires_at = CASE WHEN persistente = 1 THEN ? ELSE expires_at END
        WHERE token_hash = ? AND last_seen_at < ?`,
    ).bind(agora, plus(SESSAO_LONGA_DIAS * 86_400_000), hash, new Date(Date.now() - 5 * 60_000).toISOString()),
  ]);
  const row = (leitura.results as { id: string; email: string; name: string; role: Role; active: number }[])[0];
  if (!row || !row.active) return null;
  return { id: row.id, email: row.email, name: row.name, role: row.role, active: true };
}

export async function revokeSession(request: Request) {
  const token = readCookie(request, COOKIE);
  if (!token) return;
  await db().prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ?").bind(now(), await sha256(token)).run();
}

export async function revokeAllSessions(userId: string) {
  await db().prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(now(), userId).run();
}

/**
 * O cookie da sessão.
 *
 * COM `Max-Age` ele é gravado em disco e sobrevive a fechar o app e a
 * reiniciar o aparelho. SEM `Max-Age` ele é "de sessão": o navegador o
 * descarta quando fecha. É essa a diferença que o "manter conectado" liga e
 * desliga, e ela tem de andar junto com `sessions.persistente` — o cookie
 * sozinho não decide nada, porque quem vence a sessão é o banco.
 */
export function sessionCookie(token: string, manter = false) {
  const base = `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax`;
  return manter ? `${base}; Max-Age=${SESSAO_LONGA_DIAS * 86_400}` : base;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=") || null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Convite e redefinição. O token só existe em claro no link entregue.
// ---------------------------------------------------------------------------
export async function createInvite(userId: string, kind: "invite" | "reset", createdBy: string | null) {
  const token = hex(bytes(32));
  // Um convite pendente por tipo: o novo invalida o anterior.
  await db().prepare("UPDATE invites SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL").bind(now(), userId, kind).run();
  await db().prepare(
    "INSERT INTO invites (id,user_id,kind,token_hash,expires_at,created_by,created_at) VALUES (?,?,?,?,?,?,?)",
  ).bind(crypto.randomUUID(), userId, kind, await sha256(token), plus((kind === "invite" ? INVITE_HOURS : RESET_HOURS) * 3_600_000), createdBy, now()).run();
  return token;
}

export async function consumeInvite(token: string) {
  const row = await db().prepare(
    "SELECT id, user_id, kind FROM invites WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
  ).bind(await sha256(String(token ?? "")), now()).first<{ id: string; user_id: string; kind: string }>();
  return row ?? null;
}

export async function markInviteUsed(id: string) {
  await db().prepare("UPDATE invites SET used_at = ? WHERE id = ?").bind(now(), id).run();
}

// ---------------------------------------------------------------------------
// Auditoria. Nunca grava nome, e-mail ou telefone de cliente no detalhe.
// ---------------------------------------------------------------------------
export async function audit(actor: AuthUser | null, action: string, entity?: string, entityId?: string, detail?: unknown) {
  await db().prepare(
    "INSERT INTO audit_log (id,user_id,user_email,action,entity,entity_id,detail,at) VALUES (?,?,?,?,?,?,?,?)",
  ).bind(
    crypto.randomUUID(), actor?.id ?? null, actor?.email ?? null, action,
    entity ?? null, entityId ?? null, detail === undefined ? null : JSON.stringify(detail).slice(0, 2000), now(),
  ).run();
}

// ---------------------------------------------------------------------------
// Entrega do link de convite. Sem RESEND_API_KEY o admin repassa à mão.
// ---------------------------------------------------------------------------
const escaparHtml = (s: string) =>
  s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string));

/**
 * O instante do pedido, como vai no assunto: "08/12 às 16:05".
 *
 * Fuso de São Paulo porque o assunto é lido por gente, e o Worker roda em UTC.
 */
export function seloDoAssunto(quando: Date) {
  const p = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(quando);
  const em = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${em("day")}/${em("month")} às ${em("hour")}:${em("minute")}`;
}

/**
 * Corpo do convite. HTML simples de propósito: sem imagem (que o cliente de
 * e-mail bloqueia por padrão), sem emoji (a regra da interface vale aqui) e
 * com o link também em texto puro, porque botão que não renderiza deixa a
 * pessoa sem saída.
 *
 * O ASSUNTO LEVA A HORA DO PEDIDO, e isso não é enfeite.
 *
 * O Gmail agrupa conversa por assunto e remetente. Com "Redefinir sua senha"
 * fixo, o segundo pedido não chega como mensagem nova na caixa: ele entra
 * COLAPSADO dentro da conversa do primeiro, que segue na posição antiga da
 * lista. Quem pediu abre a conversa, clica no link de cima — o antigo — e cai
 * em "Link inválido ou expirado", porque `createInvite` invalida o pedido
 * anterior. O e-mail chegou, está na caixa de entrada, e a sensação é a de que
 * nunca chegou. Em 02/12 foi exatamente isso: a mensagem ficou NÃO LIDA dentro
 * da conversa de 01/12 e o convite dela nunca foi usado.
 *
 * Assunto distinto é a única alavanca que o Gmail respeita aqui — não existe
 * cabeçalho que peça "não agrupe" —, e de quebra ele diz qual dos dois e-mails
 * é o de agora. Vale também para o convite, que é reenviado pelo mesmo botão
 * e sofre do mesmo jeito.
 */
export function corpoDoConvite(link: string, kind: "invite" | "reset", papel?: string, quando: Date = new Date()) {
  const nome = kind === "invite" ? "Seu acesso ao AXO CRM" : "Redefinir sua senha";
  const titulo = `${nome} · ${seloDoAssunto(quando)}`;
  const acao = kind === "invite" ? "Criar minha senha" : "Redefinir minha senha";
  const prazo = kind === "invite" ? "72 horas" : "2 horas";
  /* O papel entra no convite porque é a primeira pergunta de quem recebe:
     "para que me chamaram?". SDR e closer veem telas diferentes. */
  const comoPapel = papel ? ` como ${papel}` : "";
  const abertura = kind === "invite"
    ? `Você foi incluído na equipe do AXO CRM${comoPapel}. Para entrar, crie sua senha:`
    : "Chegou um pedido para redefinir sua senha do AXO CRM. Se foi você, continue:";
  const seguro = escaparHtml(link);
  /* Um pedido novo invalida o anterior (`createInvite`). Sem dizer isso, quem
     abre a mensagem velha — a de cima na conversa agrupada do Gmail — clica
     num link que não vale mais e conclui que o CRM está quebrado. */
  const anterior = " Pedir outro link faz este deixar de valer: use sempre o e-mail mais recente.";

  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:0;background:#f4f5f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border:1px solid #e4e6ea;border-radius:12px;padding:32px;font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e2430">
<tr><td>
<p style="margin:0 0 6px;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#8a93a3">AXO CRM</p>
<h1 style="margin:0 0 18px;font-size:21px;font-weight:600;letter-spacing:-.3px">${nome}</h1>
<p style="margin:0 0 24px;color:#4a5365">${abertura}</p>
<p style="margin:0 0 24px">
  <a href="${seguro}" style="display:inline-block;background:#2f6bff;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;font-size:14px">${acao}</a>
</p>
<p style="margin:0 0 8px;font-size:12px;color:#8a93a3">Se o botão não funcionar, use este endereço:</p>
<p style="margin:0 0 24px;font-size:12px;word-break:break-all"><a href="${seguro}" style="color:#2f6bff">${seguro}</a></p>
<p style="margin:0;padding-top:18px;border-top:1px solid #eef0f3;font-size:12px;color:#8a93a3">
  O link expira em ${prazo} e só pode ser usado uma vez.${kind === "reset" ? " Se não foi você que pediu, ignore este e-mail: nada muda." : ""}${anterior}
</p>
</td></tr></table>
</td></tr></table>
</body></html>`;

  const text = `${nome} · ${seloDoAssunto(quando)}\n\n${abertura}\n\n${link}\n\nO link expira em ${prazo} e só pode ser usado uma vez.${anterior}`;
  return { assunto: titulo, html, text };
}

/**
 * Manda o convite pela fila.
 *
 * O link é único por convite, então ele serve de chave: reenviar o mesmo
 * convite não duplica e-mail, e um convite novo (link novo) sai normalmente.
 * Sem a chave do Resend a mensagem fica pendente e sai sozinha quando a chave
 * entrar — o que antes era um `sent: false` e nada mais.
 */
export async function sendInviteEmail(to: string, link: string, kind: "invite" | "reset", papel?: string) {
  const { enviar } = await import("./email");
  const { assunto, html, text } = corpoDoConvite(link, kind, papel);
  const r = await enviar({
    chave: `${kind}:${link.slice(-32)}`,
    tipo: kind === "invite" ? "convite" : "redefinir senha",
    para: to, assunto, html, texto: text,
  });
  /* `endereco-de-teste` conta como enviado para a tela não acusar erro num
     endereço que o CRM recusa de propósito — mas ele vem MARCADO, porque
     "enviado" ali quer dizer "o caminho funcionou", não "chegou". Sem essa
     marca não havia como conferir o link de um convite sem mandar um e-mail
     para alguém de verdade: para endereço de teste a fila guarda a linha sem
     o corpo, justamente para o convite de um teste não ser reenviado. */
  if (r.estado === "endereco-de-teste") return { sent: true as const, teste: true as const };
  if (r.estado === "enviado" || r.estado === "repetido") return { sent: true as const, teste: false as const };
  return { sent: false as const, teste: false as const, reason: r.estado === "sem-destinatario" ? "sem e-mail no cadastro" : r.motivo };
}
