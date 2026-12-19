// Login, logout, definição de senha por convite e "esqueci a senha".
// Segue o idioma do projeto: um POST com { action }, como /api/crm.
import { env } from "cloudflare:workers";
import { enderecoPublico } from "@/lib/endereco";
import {
  semente, audit, clearCookie, consumeInvite, createInvite, createSession, ensureUsers, findUser,
  hashPassword, isAllowed, isLocked, markInviteUsed, normalizeEmail, passwordProblem, recordAttempt,
  revokeAllSessions, revokeSession, sendInviteEmail, sessionCookie, userFromRequest, verifyPassword,
} from "@/lib/auth";
import { db } from "@/lib/d1";
import { EMAIL_DEV, devLoginLiberado } from "@/lib/dev-login";

export const dynamic = "force-dynamic";

const vars = () => env as unknown as Record<string, string | undefined>;

/** A porta do login de um clique, com as variáveis deste Worker. */
const portaDoDevLogin = (request: Request) => devLoginLiberado({
  devLogin: vars().DEV_LOGIN,
  appPublicHost: vars().APP_PUBLIC_HOST,
  url: request.url,
});

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store", ...headers } });

function verifyOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) throw new Error("Origem da solicitação inválida.");
}

export async function GET(request: Request) {
  await ensureUsers();
  /* `devLogin` é o que faz o botão existir na tela de login. Em produção ele
     nunca vem, então o botão não é renderizado — e, mesmo que fosse, a rota
     responde 404. A tela não decide nada: ela só reflete o servidor. */
  const devLogin = portaDoDevLogin(request);
  const user = await userFromRequest(request);
  if (!user) return json({ user: null, ...(devLogin ? { devLogin: true } : {}) }, 200);
  return json({ user: { email: user.email, name: user.name, role: user.role }, ...(devLogin ? { devLogin: true } : {}) });
}

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    await ensureUsers();
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? "");

    if (action === "login") return await login(request, body);
    if (action === "logout") return await logout(request);
    if (action === "sair-de-tudo") return await sairDeTudo(request);
    if (action === "definir-senha") return await definirSenha(request, body);
    if (action === "esqueci") return await esqueci(request, body);
    if (action === "dev-login") return await devLogin(request);
    if (action === "checar-token") {
      const row = await consumeInvite(String(body.token ?? ""));
      return json({ valido: !!row, tipo: row?.kind ?? null });
    }
    return json({ error: "Ação desconhecida." }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro inesperado." }, 400);
  }
}

async function login(request: Request, body: Record<string, unknown>) {
  const email = normalizeEmail(body.email);
  const password = String(body.password ?? "");
  // Mensagem única para e-mail inexistente, fora da equipe ou senha errada.
  const generico = { error: "E-mail ou senha incorretos." };

  if (await isLocked(email)) {
    await audit(null, "auth.locked", "user", email);
    return json({ error: "Muitas tentativas. Aguarde 15 minutos e tente de novo." }, 429);
  }
  if (!(await isAllowed(email))) { await recordAttempt(email, false); return json(generico, 401); }

  const user = await findUser(email);
  if (!user || !user.active || !user.password_hash || !user.password_salt) {
    await recordAttempt(email, false);
    // Conta da equipe que ainda não criou senha: diz isso, sem vazar nada.
    if (user && user.active && !user.password_hash) {
      return json({ error: "Seu acesso ainda não tem senha. Peça o link de convite ao administrador.", semSenha: true }, 403);
    }
    return json(generico, 401);
  }

  const ok = await verifyPassword(password, user.password_hash, user.password_salt, user.password_iterations ?? 600_000);
  // Senha guardada com mais iterações do que este servidor consegue conferir.
  // Não é senha errada, e dizer "e-mail ou senha incorretos" faria a pessoa
  // tentar a senha certa a noite inteira até o bloqueio.
  if (ok === "incompativel") {
    await audit(null, "auth.hash_incompativel", "user", email);
    return json({ error: "Sua senha foi criada numa versão anterior e precisa ser redefinida. Peça um link novo ao administrador.", redefinir: true }, 409);
  }
  await recordAttempt(email, ok);
  if (!ok) return json(generico, 401);

  /* "Manter conectado neste aparelho". O padrão é NÃO manter: quem não disse
     nada está num aparelho que pode não ser dele. A tela marca sozinha só no
     celular e no app instalado, onde o aparelho é pessoal. */
  const manter = body.manter === true;
  const token = await createSession(user.id, request.headers.get("user-agent"), manter);
  await audit({ id: user.id, email: user.email, name: user.name, role: user.role, active: true }, "auth.login", undefined, undefined, { manter });
  return json({ user: { email: user.email, name: user.name, role: user.role } }, 200, { "Set-Cookie": sessionCookie(token, manter) });
}

async function logout(request: Request) {
  const user = await userFromRequest(request);
  await revokeSession(request);
  if (user) await audit(user, "auth.logout");
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
}

/**
 * "Sair de todos os aparelhos".
 *
 * Derruba TODAS as sessões da pessoa, inclusive a que está pedindo — é o que
 * ela quer quando perdeu o celular ou entrou num computador de terceiro. O
 * cookie desta aba sai junto, senão a tela seguinte tentaria falar com uma
 * sessão que não existe mais e pareceria um erro.
 *
 * Não pede senha de novo porque quem chama já está autenticado nesta sessão, e
 * o efeito é só remover acesso — nunca dar.
 */
async function sairDeTudo(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  await revokeAllSessions(user.id);
  await audit(user, "auth.sair_de_tudo");
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
}

async function definirSenha(request: Request, body: Record<string, unknown>) {
  const row = await consumeInvite(String(body.token ?? ""));
  if (!row) return json({ error: "Link inválido ou expirado. Peça um novo ao administrador." }, 400);

  const password = String(body.password ?? "");
  const problema = passwordProblem(password);
  if (problema) return json({ error: problema }, 400);

  const { hash, salt, iterations } = await hashPassword(password);
  await db().prepare(
    "UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ? WHERE id = ?",
  ).bind(hash, salt, iterations, new Date().toISOString(), row.user_id).run();
  await markInviteUsed(row.id);
  // Trocar senha derruba as outras sessões.
  await revokeAllSessions(row.user_id);

  const user = await db().prepare("SELECT id,email,name,role FROM users WHERE id = ?").bind(row.user_id)
    .first<{ id: string; email: string; name: string; role: "admin" | "member" }>();
  if (!user) return json({ error: "Usuário não encontrado." }, 400);

  const manter = body.manter === true;
  const token = await createSession(user.id, request.headers.get("user-agent"), manter);
  await audit({ ...user, active: true }, row.kind === "invite" ? "auth.senha_criada" : "auth.senha_redefinida");
  return json({ user: { email: user.email, name: user.name, role: user.role } }, 200, { "Set-Cookie": sessionCookie(token, manter) });
}

/**
 * Entrar como a conta de teste da máquina, sem senha.
 *
 * O 404 é a resposta de tudo o que não passa. Não é 403 de propósito: 403
 * confirma que o caminho existe, e para quem está procurando isso já é
 * informação. Em produção esta rota é indistinguível de uma que não existe.
 *
 * Nada aqui aceita escolher QUEM entrar: o e-mail é fixo, e é uma conta de
 * domínio `@nexo.local` que só o seed da máquina cria.
 */
async function devLogin(request: Request) {
  const naoExiste = () => json({ error: "Not found." }, 404);
  if (!portaDoDevLogin(request)) return naoExiste();

  /* A QUARTA TRAVA: a conta precisa existir e estar ativa. Em produção ela não
     existe, então mesmo as três primeiras falhando juntas não abriria nada. */
  const user = await findUser(EMAIL_DEV);
  if (!user || !user.active) return naoExiste();

  const token = await createSession(user.id, request.headers.get("user-agent"), false);
  await audit({ id: user.id, email: user.email, name: user.name, role: user.role, active: true }, "auth.dev_login");
  return json({ user: { email: user.email, name: user.name, role: user.role } }, 200, { "Set-Cookie": sessionCookie(token, false) });
}

async function esqueci(request: Request, body: Record<string, unknown>) {
  const email = normalizeEmail(body.email);
  // Resposta idêntica em qualquer caso, para não revelar quem é da equipe.
  const resposta = json({ ok: true, mensagem: "Se este e-mail tiver acesso, o link de redefinição foi enviado." });
  if (!(await isAllowed(email))) return resposta;
  const user = await findUser(email);
  if (!user || !user.active) return resposta;

  const token = await createInvite(user.id, "reset", null);
  /* Era aqui o bug: `base || "http://127.0.0.1:5173"`, com `APP_URL` que nunca
     existiu nos segredos do Worker — todo pedido de senha em produção mandava
     o endereço da máquina de quem programou. Quem decide isto agora é
     `lib/endereco`, e em produção ele não devolve endereço local. */
  const link = `${enderecoPublico(request)}/definir-senha?token=${token}`;
  const envio = await sendInviteEmail(user.email, link, "reset");
  await audit(null, "auth.reset_solicitado", "user", user.id, { entregue: envio.sent });
  // Sem provedor de e-mail configurado, o link sai aqui para o próprio dono do e-mail.
  return envio.sent ? resposta : json({ ok: true, mensagem: "Sem provedor de e-mail configurado. Use o link abaixo.", link });
}

export const EQUIPE = semente;
