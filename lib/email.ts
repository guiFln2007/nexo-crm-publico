// A porta única por onde sai todo e-mail do CRM.
//
// Antes cada caminho falava direto com o Resend: o convite em `auth.ts`, o
// aviso de call em `avisar-call.ts`. Com a chave ausente, cada um resolvia à
// sua maneira — um devolvia `sent: false`, o outro escrevia "pendente" no log
// de auditoria — e o e-mail simplesmente não existia mais. Ninguém sabia
// quantos tinham ficado pelo caminho, e nada reenviava.
//
// Aqui tudo passa por uma fila no banco:
//
//   1. a mensagem entra na fila com uma CHAVE que a identifica;
//   2. tenta sair na hora;
//   3. se não sair — sem chave de API, Resend fora, rede ruim — fica
//      `pendente` e o cron de um minuto tenta de novo, com espera crescente.
//
// A chave é o que impede e-mail repetido. "lembrete:<id da call>" só existe
// uma vez, aconteça o que acontecer com o cron: duas rodadas no mesmo minuto,
// uma rodada que demorou, um retry depois de erro. `INSERT OR IGNORE` resolve
// isso no banco, que é o único lugar onde dois isolates concordam.
//
// Nada aqui pode derrubar quem chamou. Agendar uma call que não mandou e-mail
// é um problema; não agendar a call por causa do e-mail é pior.
import { env } from "cloudflare:workers";
import { db } from "./d1";
import { corrigirLinksLocais } from "./endereco";

const vars = () => env as unknown as Record<string, string | undefined>;

export type Anexo = { nome: string; tipo: string; conteudoBase64: string };

export type Mensagem = {
  /** Identifica a mensagem para sempre. Mesma chave, um e-mail só. */
  chave: string;
  tipo: string;
  para: string;
  assunto: string;
  html: string;
  texto: string;
  anexo?: Anexo;
};

export type Resultado =
  | { estado: "enviado"; id?: string }
  | { estado: "repetido" }
  | { estado: "pendente"; motivo: string }
  | { estado: "sem-destinatario" }
  | { estado: "endereco-de-teste" };

/**
 * Endereço que NÃO existe no mundo, e por isso nunca é entregue ao Resend.
 *
 * As contas de auditoria usam `auditoria+...@nexo.local`, e o fluxo ponta a
 * ponta marca três calls por rodada. Com a chave ligada, isso viraria uma
 * dezena de e-mails por teste para um domínio que não resolve — e bounce em
 * série é o jeito mais rápido de queimar a reputação de um domínio de envio.
 * A mensagem fica registrada como `teste`: dá para conferir que o caminho
 * funcionou, sem ninguém do outro lado.
 */
const ENDERECO_DE_TESTE = /@(nexo\.local|localhost|example\.(com|org|net)|test|invalid)$/i;

const TETO_TENTATIVAS = 6;
/* Espera entre tentativas: 1, 4, 15, 60 minutos e depois de hora em hora. O
   caso comum de falha aqui não é intermitência de rede — é a chave que ainda
   não foi cadastrada, e essa espera pode durar dias. */
const ESPERAS = [60, 240, 900, 3600, 3600, 3600];

export const TABELA_EMAIL =
  `CREATE TABLE IF NOT EXISTS email_fila (
    id TEXT PRIMARY KEY,
    chave TEXT NOT NULL UNIQUE,
    tipo TEXT NOT NULL,
    para TEXT NOT NULL,
    assunto TEXT NOT NULL,
    html TEXT NOT NULL,
    texto TEXT NOT NULL,
    anexo_nome TEXT,
    anexo_tipo TEXT,
    anexo_conteudo TEXT,
    estado TEXT NOT NULL,
    tentativas INTEGER NOT NULL DEFAULT 0,
    erro TEXT,
    proxima_em TEXT,
    criado_em TEXT NOT NULL,
    enviado_em TEXT,
    resend_id TEXT)`;
export const INDICE_EMAIL =
  "CREATE INDEX IF NOT EXISTS email_fila_pendentes ON email_fila (estado, proxima_em)";

let pronto = false;
export async function garantirFila() {
  if (pronto) return;
  await db().batch([db().prepare(TABELA_EMAIL), db().prepare(INDICE_EMAIL)]);
  /* A coluna nasceu depois da tabela: `CREATE TABLE IF NOT EXISTS` não
     acrescenta coluna em tabela que já existe, e o banco de produção já
     tinha a dele. O erro de coluna repetida é o caso normal aqui. */
  try { await db().prepare("ALTER TABLE email_fila ADD COLUMN resend_id TEXT").run(); }
  catch { /* já existe */ }
  pronto = true;
}

export const temChave = () => !!vars().RESEND_API_KEY;

/** O remetente. Sem domínio verificado, só o de teste do Resend entrega. */
export const remetente = () => vars().RESEND_FROM || "AXO CRM <onboarding@resend.dev>";

/**
 * Para onde vai a resposta.
 *
 * O remetente é um endereço de envio (`nexo@mail.exemplo.com.br`) e ninguém
 * lê o que chega nele. Quem responder o aviso de call falando com uma caixa
 * morta acha que falou com a gente — por isso a resposta vai para uma caixa
 * de verdade. É o mesmo padrão das operações LTA e LTG.
 */
export const responderPara = () => vars().RESEND_REPLY_TO || "";

/** base64 de um texto UTF-8, que é como o Resend recebe anexo. */
export function base64(texto: string): string {
  const bytes = new TextEncoder().encode(texto);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * Entrega direto no Resend. Só isto fala com a rede — é o ponto que o teste
 * troca por um dublê.
 */
export async function entregarNoResend(m: Mensagem): Promise<{ ok: true; id?: string } | { ok: false; motivo: string }> {
  const chave = vars().RESEND_API_KEY;
  if (!chave) return { ok: false, motivo: "RESEND_API_KEY ausente" };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: remetente(),
        to: [m.para],
        ...(responderPara() ? { reply_to: responderPara() } : {}),
        subject: m.assunto,
        html: m.html,
        text: m.texto,
        ...(m.anexo
          ? { attachments: [{ filename: m.anexo.nome, content: m.anexo.conteudoBase64, contentType: m.anexo.tipo }] }
          : {}),
      }),
    });
    if (r.ok) {
      /* O id do Resend fica guardado: é por ele que se pergunta depois se a
         mensagem foi ENTREGUE, e não só aceita. "Aceitou" e "chegou" são
         coisas diferentes — entre uma e outra existem bounce, spam e
         suppress. */
      let id: string | undefined;
      try { id = ((await r.json()) as { id?: string }).id; } catch { /* sem corpo */ }
      return { ok: true, id };
    }
    /* O motivo importa mais do que o número: "domínio não verificado" e
       "chave inválida" são os dois 403, e pedem ações diferentes. */
    let detalhe = "";
    try { detalhe = ((await r.json()) as { message?: string }).message ?? ""; } catch { /* sem corpo */ }
    return { ok: false, motivo: `Resend ${r.status}${detalhe ? `: ${detalhe}` : ""}` };
  } catch (e) {
    return { ok: false, motivo: e instanceof Error ? e.message : "falha de rede" };
  }
}

/** Trocável no teste, para não falar com a rede de verdade. */
let entregar = entregarNoResend;
export function usarEntregador(fn: typeof entregarNoResend) { entregar = fn; }
export function entregadorDeVerdade() { entregar = entregarNoResend; }

const agora = () => new Date().toISOString();
const daquiA = (segundos: number) => new Date(Date.now() + segundos * 1000).toISOString();

/**
 * Põe na fila e tenta mandar agora.
 *
 * Devolve "repetido" quando a chave já existia: é o caminho normal de um
 * lembrete que o cron reavaliou, não um erro.
 */
export async function enviar(entrada: Mensagem): Promise<Resultado> {
  if (!entrada.para || !entrada.para.includes("@")) return { estado: "sem-destinatario" };
  await garantirFila();

  /* NENHUM e-mail de produção sai com link para a máquina de quem programou.
     Em 26/11 o "Esqueci minha senha" mandou `http://127.0.0.1:5173/definir-senha`
     para o dono do CRM: o link não abre, e quem recebe conclui que o sistema
     está quebrado. A causa foi um padrão escrito no código de UMA rota — então
     a barreira fica aqui, por onde todo e-mail passa, e não em cada rota. */
  const corpo = corrigirLinksLocais(entrada.html);
  const puro = corrigirLinksLocais(entrada.texto);
  const m: Mensagem = corpo.trocou || puro.trocou
    ? { ...entrada, html: corpo.texto, texto: puro.texto }
    : entrada;
  if (corpo.trocou || puro.trocou) {
    console.log(`[email] ${corpo.trocou + puro.trocou} link local trocado pelo endereço publicado em "${m.assunto}"`);
  }

  if (ENDERECO_DE_TESTE.test(m.para.trim())) {
    await db().prepare(
      `INSERT OR IGNORE INTO email_fila
        (id, chave, tipo, para, assunto, html, texto, estado, criado_em, erro)
        VALUES (?,?,?,?,?,'','', 'teste', ?, 'endereco de teste: nao foi entregue de proposito')`,
    ).bind(crypto.randomUUID(), m.chave, m.tipo, m.para, m.assunto, agora()).run();
    return { estado: "endereco-de-teste" };
  }

  const id = crypto.randomUUID();
  const r = await db().prepare(
    `INSERT OR IGNORE INTO email_fila
      (id, chave, tipo, para, assunto, html, texto, anexo_nome, anexo_tipo, anexo_conteudo, estado, criado_em, proxima_em)
      VALUES (?,?,?,?,?,?,?,?,?,?, 'pendente', ?, ?)`,
  ).bind(
    id, m.chave, m.tipo, m.para, m.assunto, m.html, m.texto,
    m.anexo?.nome ?? null, m.anexo?.tipo ?? null, m.anexo?.conteudoBase64 ?? null,
    agora(), agora(),
  ).run();
  // Chave repetida: o e-mail já existe, e não se manda duas vezes.
  if (!(r.meta.changes ?? 0)) return { estado: "repetido" };

  const saida = await entregar(m);
  if (saida.ok) {
    await db().prepare("UPDATE email_fila SET estado = 'enviado', enviado_em = ?, tentativas = 1, proxima_em = NULL, resend_id = ? WHERE id = ?")
      .bind(agora(), saida.id ?? null, id).run();
    return { estado: "enviado", id: saida.id };
  }
  await db().prepare("UPDATE email_fila SET tentativas = 1, erro = ?, proxima_em = ? WHERE id = ?")
    .bind(saida.motivo.slice(0, 300), daquiA(ESPERAS[0]), id).run();
  return { estado: "pendente", motivo: saida.motivo };
}

type Guardada = {
  id: string; chave: string; tipo: string; para: string; assunto: string; html: string; texto: string;
  anexo_nome: string | null; anexo_tipo: string | null; anexo_conteudo: string | null; tentativas: number;
};

/**
 * Tenta de novo o que ficou para trás. Roda no cron de um minuto.
 *
 * Poucas por rodada de propósito: a fila só cresce quando algo está errado, e
 * quando a chave entrar depois de uma semana parada não convém despejar
 * trezentos e-mails de uma vez em cima de quem for receber.
 */
export async function drenarFila(limite = 10) {
  await garantirFila();
  const { results } = await db().prepare(
    `SELECT id, chave, tipo, para, assunto, html, texto, anexo_nome, anexo_tipo, anexo_conteudo, tentativas
       FROM email_fila WHERE estado = 'pendente' AND (proxima_em IS NULL OR proxima_em <= ?)
       ORDER BY criado_em LIMIT ?`,
  ).bind(agora(), limite).all<Guardada>();
  const fila = results ?? [];
  if (!fila.length) return { tentadas: 0, enviadas: 0, pendentes: 0, desistidas: 0 };

  let enviadas = 0, pendentes = 0, desistidas = 0;
  for (const g of fila) {
    const saida = await entregar({
      chave: g.chave, tipo: g.tipo, para: g.para, assunto: g.assunto, html: g.html, texto: g.texto,
      anexo: g.anexo_conteudo ? { nome: g.anexo_nome!, tipo: g.anexo_tipo!, conteudoBase64: g.anexo_conteudo } : undefined,
    });
    const n = g.tentativas + 1;
    if (saida.ok) {
      await db().prepare("UPDATE email_fila SET estado = 'enviado', enviado_em = ?, tentativas = ?, proxima_em = NULL, erro = NULL, resend_id = ? WHERE id = ?")
        .bind(agora(), n, saida.id ?? null, g.id).run();
      enviadas += 1;
    } else if (n >= TETO_TENTATIVAS) {
      /* Desistir não é apagar: a linha fica, com o motivo, para alguém poder
         reenviar depois de consertar a causa. */
      await db().prepare("UPDATE email_fila SET estado = 'desistiu', tentativas = ?, erro = ?, proxima_em = NULL WHERE id = ?")
        .bind(n, saida.motivo.slice(0, 300), g.id).run();
      desistidas += 1;
    } else {
      await db().prepare("UPDATE email_fila SET tentativas = ?, erro = ?, proxima_em = ? WHERE id = ?")
        .bind(n, saida.motivo.slice(0, 300), daquiA(ESPERAS[Math.min(n, ESPERAS.length - 1)]), g.id).run();
      pendentes += 1;
    }
  }
  return { tentadas: fila.length, enviadas, pendentes, desistidas };
}

/** Devolve as desistências para a fila — depois de a chave entrar, por exemplo. */
export async function retomarDesistidas() {
  await garantirFila();
  const r = await db().prepare(
    "UPDATE email_fila SET estado = 'pendente', tentativas = 0, proxima_em = ? WHERE estado = 'desistiu'",
  ).bind(agora()).run();
  return { retomadas: r.meta.changes ?? 0 };
}

export type EstadoDoEmail = {
  temChave: boolean;
  remetente: string;
  responderPara: string;
  dominio: string;
  enviados: number;
  pendentes: number;
  desistidos: number;
  ultimoErro: string | null;
  ultimoEnvio: string | null;
  recentes: { tipo: string; para: string; assunto: string; estado: string; erro: string | null; quando: string }[];
};

/** O que a tela de Integrações mostra. Uma ida ao banco. */
export async function estadoDoEmail(): Promise<EstadoDoEmail> {
  await garantirFila();
  const [contas, recentes] = await db().batch<Record<string, unknown>>([
    db().prepare(
      `SELECT estado, COUNT(*) AS quantos, MAX(enviado_em) AS ultimo,
              MAX(CASE WHEN erro IS NOT NULL THEN erro END) AS erro
         FROM email_fila GROUP BY estado`,
    ),
    db().prepare(
      `SELECT tipo, para, assunto, estado, erro, COALESCE(enviado_em, criado_em) AS quando
         FROM email_fila ORDER BY criado_em DESC LIMIT 12`,
    ),
  ]);
  const linhas = (contas.results ?? []) as { estado: string; quantos: number; ultimo: string | null; erro: string | null }[];
  const conta = (e: string) => linhas.find((l) => l.estado === e)?.quantos ?? 0;
  // `teste` nao entra em nenhuma conta: nao saiu, e nao deveria ter saido.
  const de = remetente();
  return {
    temChave: temChave(),
    remetente: de,
    responderPara: responderPara(),
    dominio: (de.match(/@([^>\s]+)/)?.[1] ?? "").toLowerCase(),
    enviados: conta("enviado"),
    pendentes: conta("pendente"),
    desistidos: conta("desistiu"),
    ultimoErro: linhas.find((l) => l.erro)?.erro ?? null,
    ultimoEnvio: linhas.find((l) => l.estado === "enviado")?.ultimo ?? null,
    recentes: ((recentes.results ?? []) as EstadoDoEmail["recentes"]),
  };
}
