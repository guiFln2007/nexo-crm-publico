// Liberação de acesso da Mentoria, disparada pela venda aprovada.
//
// Mora aqui, e não na rota do webhook, pelo mesmo motivo do aviso no celular:
// venda de mentoria entra por cinco caminhos (webhook da Cakto, sondagem da
// TMB, busca rápida, reconciliação diária e venda registrada na mão) e a
// liberação tem de ser a mesma nos cinco. O ponto em comum é o `upsertSale`.
//
// O desenho é o da `email_fila`, e por uma razão aprendida ali: a chamada
// podia simplesmente não acontecer — a área de membros fora do ar, um 500
// passageiro, rede ruim — e sem fila ninguém saberia quantos compradores
// ficaram sem acesso, nem haveria o que tentasse de novo.
//
//   1. a venda entra na fila com uma CHAVE (plataforma + pedido);
//   2. tenta liberar na hora;
//   3. se não sair, fica `pendente` e o cron de um minuto tenta de novo, com
//      espera crescente;
//   4. se desistir, o Gui recebe um push com o motivo.
//
// A chave é o que impede acesso liberado duas vezes. `INSERT OR IGNORE` numa
// coluna UNIQUE resolve isso no banco, que é o único lugar onde dois isolates
// concordam. Do outro lado, a mentoria tem a trava dela (`m_liberacoes`) — são
// duas porque a daqui economiza a chamada e a de lá é a que vale.
import { env } from "cloudflare:workers";
import type { Line, NormalSale } from "./tipos";
import { db } from "../d1";
import { avisarPessoa, pushConfigurado } from "../push";

const vars = () => env as unknown as Record<string, string | undefined>;

const URL_PADRAO = "https://mentoria.adsborbaplace.site/api/integracao/venda-aprovada";
const endereco = () => vars().MENTORIA_LIBERACAO_URL || URL_PADRAO;
const segredo = () => vars().MENTORIA_INTEGRACAO_SECRET || "";

/** `true` quando a liberação automática está configurada. */
export const liberacaoConfigurada = () => !!segredo();

/**
 * Venda paga há mais de um dia não é compra nova; é importação atrasada.
 *
 * A janela existe pelo mesmo motivo da do aviso no celular: a primeira
 * importação de uma conta passa pelo `upsertSale` com onze mil pedidos. Aqui
 * ela é de um dia, e não de uma hora, porque boleto compensado e venda que a
 * TMB só devolve na varredura diária chegam atrasados — e perder a liberação
 * de um comprador é pior do que liberar um que já tinha acesso (esse cai em
 * `ja_tinha_acesso`, sem e-mail e sem senha nova).
 */
const JANELA = 24 * 3_600_000;

const TETO_TENTATIVAS = 6;
/* Espera entre tentativas: 30s, 2min, 10min, 30min, 1h, 1h. Começa curta de
   propósito — quem acabou de pagar está olhando a caixa de entrada. */
const ESPERAS = [30, 120, 600, 1800, 3600, 3600];

/**
 * Endereço que não é de ninguém. As contas de auditoria usam
 * `auditoria+...@nexo.local`, e venda de teste da plataforma vem com
 * `example.com`. Nenhum dos dois merece um aluno criado na mentoria.
 */
const ENDERECO_DE_TESTE = /@(nexo\.local|localhost|example\.(com|org|net)|test|invalid)$/i;

export const TABELA_LIBERACAO =
  `CREATE TABLE IF NOT EXISTS liberacao_fila (
    id TEXT PRIMARY KEY,
    chave TEXT NOT NULL UNIQUE,
    sale_id TEXT,
    plataforma TEXT NOT NULL,
    pedido TEXT NOT NULL,
    produto TEXT,
    email TEXT,
    nome TEXT,
    telefone TEXT,
    estado TEXT NOT NULL,
    tentativas INTEGER NOT NULL DEFAULT 0,
    erro TEXT,
    proxima_em TEXT,
    criado_em TEXT NOT NULL,
    liberado_em TEXT,
    passo_a_passo_em TEXT)`;
export const INDICE_LIBERACAO =
  "CREATE INDEX IF NOT EXISTS liberacao_fila_pendentes ON liberacao_fila (estado, proxima_em)";
/* O card do lead pergunta "esta pessoa já recebeu o acesso?" pelo e-mail. Sem
   índice isso é uma varredura da tabela por card desenhado. */
export const INDICE_LIBERACAO_EMAIL =
  "CREATE INDEX IF NOT EXISTS liberacao_fila_email ON liberacao_fila (email)";

let pronto = false;
export async function garantirFilaDeLiberacao() {
  if (pronto) return;
  await db().batch([
    db().prepare(TABELA_LIBERACAO),
    db().prepare(INDICE_LIBERACAO),
    db().prepare(INDICE_LIBERACAO_EMAIL),
  ]);
  /* A coluna nasceu depois da tabela: CREATE TABLE IF NOT EXISTS não
     acrescenta coluna em tabela que já existe. Erro de coluna repetida é o
     caso normal aqui. */
  try { await db().prepare("ALTER TABLE liberacao_fila ADD COLUMN passo_a_passo_em TEXT").run(); }
  catch { /* já existe */ }
  pronto = true;
}

/** Só para os testes, que criam a tabela num banco novo a cada arquivo. */
export function esquecerFilaDeLiberacao() { pronto = false; }

const agora = () => new Date().toISOString();
const daquiA = (segundos: number) => new Date(Date.now() + segundos * 1000).toISOString();

/** E-mail mascarado para log: `gui***@gmail.com`. Log não guarda e-mail inteiro. */
export function mascarar(email: string | null): string {
  if (!email) return "(sem e-mail)";
  const [user, dominio] = email.split("@");
  if (!dominio) return "***";
  return `${user.slice(0, 3)}***@${dominio}`;
}

export const normalizarEmail = (v: unknown) => String(v ?? "").trim().toLowerCase();

export type Liberacao = {
  chave: string;
  saleId: string | null;
  plataforma: string;
  pedido: string;
  produto: string | null;
  email: string | null;
  nome: string | null;
  telefone: string | null;
};

export type Saida =
  /** Acesso criado agora. */
  | { estado: "liberado"; passoAPasso?: boolean }
  /** O e-mail já tinha acesso: a senha não mudou, mas o passo a passo sai. */
  | { estado: "ja_tinha_acesso"; passoAPasso?: boolean }
  /** A mentoria já havia liberado esta venda. */
  | { estado: "repetido"; passoAPasso?: boolean }
  /** Venda sem e-mail: ninguém libera sozinho. */
  | { estado: "manual"; motivo: string }
  /** Vale tentar de novo. */
  | { estado: "pendente"; motivo: string };

/**
 * A chamada à mentoria. Só isto fala com a rede — é o ponto que o teste troca
 * por um dublê.
 *
 * O código HTTP é o contrato: 200 resolvido, 202 em andamento, 422 manual,
 * qualquer outro vale repetir.
 */
export async function chamarMentoria(l: Liberacao): Promise<Saida> {
  const chave = segredo();
  if (!chave) return { estado: "pendente", motivo: "MENTORIA_INTEGRACAO_SECRET ausente" };
  try {
    const r = await fetch(endereco(), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-nexo-integracao-secret": chave },
      body: JSON.stringify({
        pedidoId: l.chave,
        email: l.email,
        nome: l.nome ?? "",
        telefone: l.telefone ?? "",
        origem: `nexo-crm:${l.plataforma}`,
      }),
    });

    let corpo: { status?: string; erro?: string; error?: string; emailEnviado?: boolean; passoAPassoEnviado?: boolean } = {};
    try { corpo = (await r.json()) as typeof corpo; } catch { /* sem corpo */ }

    if (r.ok) {
      const passoAPasso = corpo.passoAPassoEnviado === true;
      if (corpo.status === "liberado") return { estado: "liberado", passoAPasso };
      if (corpo.status === "ja_tinha_acesso") return { estado: "ja_tinha_acesso", passoAPasso };
      if (corpo.status === "repetido") return { estado: "repetido", passoAPasso };
      return { estado: "liberado", passoAPasso };
    }
    if (r.status === 422) return { estado: "manual", motivo: corpo.status === "sem_email" ? "venda sem e-mail" : "a mentoria pediu liberação manual" };
    const detalhe = corpo.erro || corpo.error || "";
    return { estado: "pendente", motivo: `mentoria ${r.status}${detalhe ? `: ${detalhe}` : ""}` };
  } catch (e) {
    return { estado: "pendente", motivo: e instanceof Error ? e.message : "falha de rede" };
  }
}

/** Trocável no teste, para não falar com a mentoria de verdade. */
let liberar = chamarMentoria;
export function usarLiberador(fn: typeof chamarMentoria) { liberar = fn; }
export function liberadorDeVerdade() { liberar = chamarMentoria; }

/** Push para os admins do CRM. Nunca lança: aviso é o acessório, não o serviço. */
async function avisarDono(titulo: string, texto: string) {
  if (!pushConfigurado()) return;
  try {
    const { results } = await db().prepare(
      "SELECT email FROM users WHERE role = 'admin' AND active = 1",
    ).all<{ email: string }>();
    for (const u of results ?? []) {
      await avisarPessoa(u.email, { titulo, texto, url: "/", tag: "nexo-liberacao" });
    }
  } catch { /* o estado continua na fila, com o motivo */ }
}

async function gravarSaida(id: string, chave: string, l: Liberacao, saida: Saida, tentativas: number) {
  if (saida.estado === "liberado" || saida.estado === "ja_tinha_acesso" || saida.estado === "repetido") {
    /* `passo_a_passo_em` só é carimbado quando a mentoria confirma que MANDOU
       agora. Numa repetição ela devolve `false` (já tinha mandado), e aí a
       data que já está gravada aqui é a certa — por isso o COALESCE em vez de
       sobrescrever. */
    await db().prepare(
      `UPDATE liberacao_fila SET estado = ?, tentativas = ?, erro = NULL, proxima_em = NULL, liberado_em = ?,
         passo_a_passo_em = CASE WHEN ? = 1 THEN ? ELSE passo_a_passo_em END
       WHERE id = ?`,
    ).bind(saida.estado, tentativas, agora(), saida.passoAPasso ? 1 : 0, agora(), id).run();
    console.log(`[liberacao] ${chave}: ${saida.estado}${saida.passoAPasso ? " + passo a passo" : ""} (${mascarar(l.email)})`);
    return;
  }

  if (saida.estado === "manual") {
    await db().prepare(
      "UPDATE liberacao_fila SET estado = 'manual', tentativas = ?, erro = ?, proxima_em = NULL WHERE id = ?",
    ).bind(tentativas, saida.motivo.slice(0, 300), id).run();
    console.log(`[liberacao] ${chave}: manual — ${saida.motivo}`);
    await avisarDono(
      "Acesso para liberar na mão",
      `${l.produto || "Mentoria"} · ${l.nome || "comprador sem nome"} · ${saida.motivo}`,
    );
    return;
  }

  if (tentativas >= TETO_TENTATIVAS) {
    /* Desistir não é apagar: a linha fica, com o motivo, para alguém liberar
       pela tela do admin depois de consertar a causa. */
    await db().prepare(
      "UPDATE liberacao_fila SET estado = 'desistiu', tentativas = ?, erro = ?, proxima_em = NULL WHERE id = ?",
    ).bind(tentativas, saida.motivo.slice(0, 300), id).run();
    console.log(`[liberacao] ${chave}: desistiu depois de ${tentativas} — ${saida.motivo}`);
    await avisarDono(
      "Acesso NÃO foi liberado",
      `${l.produto || "Mentoria"} · ${l.nome || "comprador"} · ${saida.motivo}`,
    );
    return;
  }

  await db().prepare(
    "UPDATE liberacao_fila SET tentativas = ?, erro = ?, proxima_em = ? WHERE id = ?",
  ).bind(tentativas, saida.motivo.slice(0, 300), daquiA(ESPERAS[Math.min(tentativas, ESPERAS.length - 1)]), id).run();
}

/**
 * Põe na fila e tenta liberar agora.
 *
 * Devolve `repetido` quando a chave já existia — é o caminho normal de uma
 * venda que a reconciliação reviu, não um erro.
 */
export async function enfileirarLiberacao(l: Liberacao): Promise<Saida | { estado: "repetido" }> {
  await garantirFilaDeLiberacao();

  const email = normalizarEmail(l.email);
  const dados: Liberacao = { ...l, email: email || null };

  // Endereço de teste entra na fila marcado, e não é chamado: dá para conferir
  // que o caminho rodou sem criar um aluno de mentira na área de membros.
  if (email && ENDERECO_DE_TESTE.test(email)) {
    await db().prepare(
      `INSERT OR IGNORE INTO liberacao_fila
        (id, chave, sale_id, plataforma, pedido, produto, email, nome, telefone, estado, erro, criado_em)
        VALUES (?,?,?,?,?,?,?,?,?, 'teste', 'endereco de teste: nao foi liberado de proposito', ?)`,
    ).bind(crypto.randomUUID(), l.chave, l.saleId, l.plataforma, l.pedido, l.produto, email, l.nome, l.telefone, agora()).run();
    return { estado: "manual", motivo: "endereço de teste" };
  }

  const id = crypto.randomUUID();
  const entrada = await db().prepare(
    `INSERT OR IGNORE INTO liberacao_fila
      (id, chave, sale_id, plataforma, pedido, produto, email, nome, telefone, estado, tentativas, criado_em, proxima_em)
      VALUES (?,?,?,?,?,?,?,?,?, 'pendente', 0, ?, ?)`,
  ).bind(id, l.chave, l.saleId, l.plataforma, l.pedido, l.produto, email || null, l.nome, l.telefone, agora(), agora()).run();

  // Chave repetida: esta venda já passou por aqui.
  if (!(entrada.meta.changes ?? 0)) return { estado: "repetido" };

  // Venda sem e-mail não vira chamada: insistir não faz o e-mail aparecer.
  if (!email || !email.includes("@")) {
    const saida: Saida = { estado: "manual", motivo: "venda sem e-mail" };
    await gravarSaida(id, l.chave, dados, saida, 1);
    return saida;
  }

  const saida = await liberar(dados);
  await gravarSaida(id, l.chave, dados, saida, 1);
  return saida;
}

type Guardada = {
  id: string; chave: string; sale_id: string | null; plataforma: string; pedido: string;
  produto: string | null; email: string | null; nome: string | null; telefone: string | null;
  tentativas: number;
};

/**
 * Tenta de novo o que ficou para trás. Roda no cron de um minuto, junto da
 * fila de e-mail.
 *
 * Poucas por rodada: a fila só cresce quando algo está errado, e quando a área
 * de membros voltar não convém despejar trezentas criações de usuário nela de
 * uma vez.
 */
export async function drenarLiberacoes(limite = 5) {
  await garantirFilaDeLiberacao();
  const { results } = await db().prepare(
    `SELECT id, chave, sale_id, plataforma, pedido, produto, email, nome, telefone, tentativas
       FROM liberacao_fila WHERE estado = 'pendente' AND (proxima_em IS NULL OR proxima_em <= ?)
       ORDER BY criado_em LIMIT ?`,
  ).bind(agora(), limite).all<Guardada>();
  const fila = results ?? [];
  if (!fila.length) return { tentadas: 0, liberadas: 0, pendentes: 0, desistidas: 0, manuais: 0 };

  let liberadas = 0, pendentes = 0, desistidas = 0, manuais = 0;
  for (const g of fila) {
    const dados: Liberacao = {
      chave: g.chave, saleId: g.sale_id, plataforma: g.plataforma, pedido: g.pedido,
      produto: g.produto, email: g.email, nome: g.nome, telefone: g.telefone,
    };
    const saida = await liberar(dados);
    const n = g.tentativas + 1;
    await gravarSaida(g.id, g.chave, dados, saida, n);

    if (saida.estado === "liberado" || saida.estado === "ja_tinha_acesso" || saida.estado === "repetido") liberadas += 1;
    else if (saida.estado === "manual") manuais += 1;
    else if (n >= TETO_TENTATIVAS) desistidas += 1;
    else pendentes += 1;
  }
  return { tentadas: fila.length, liberadas, pendentes, desistidas, manuais };
}

/** Devolve as desistências para a fila — depois de consertar a causa. */
export async function retomarLiberacoes() {
  await garantirFilaDeLiberacao();
  const r = await db().prepare(
    "UPDATE liberacao_fila SET estado = 'pendente', tentativas = 0, proxima_em = ?, erro = NULL WHERE estado IN ('desistiu','manual')",
  ).bind(agora()).run();
  return { retomadas: r.meta.changes ?? 0 };
}

/**
 * `true` quando esta venda merece liberar acesso agora.
 *
 * Não exige venda CRIADA, e isso é o ponto: boleto nasce `pendente` e só vira
 * `aprovada` numa rodada seguinte, quando a linha já existe. Quem exigisse
 * `criada` deixaria todo boleto sem acesso. O que protege contra repetição é a
 * chave única da fila, não a novidade da linha.
 */
export function vendaMereceLiberacao(
  sale: NormalSale,
  line: Line,
  escreveu: boolean,
  agoraMs = Date.now(),
): boolean {
  if (line !== "MENTORIA") return false;
  if (sale.status !== "aprovada" || !sale.paidAt) return false;
  // Nada mudou nesta rodada: é reimportação de venda que já está liberada.
  if (!escreveu) return false;
  const pago = Date.parse(sale.paidAt);
  if (!Number.isFinite(pago)) return false;
  // Data no futuro é relógio errado da plataforma, não venda de amanhã.
  return pago <= agoraMs + 60_000 && agoraMs - pago <= JANELA;
}

/**
 * Enfileira a liberação, se for o caso. Nunca lança: liberação quebrada não
 * pode impedir uma venda de ser gravada.
 */
export async function talvezLiberarMentoria(
  sale: NormalSale,
  line: Line,
  escreveu: boolean,
  saleId: string,
) {
  if (!vendaMereceLiberacao(sale, line, escreveu)) return;
  if (!liberacaoConfigurada()) {
    console.log(`[liberacao] ${sale.platform}:${sale.orderId} ignorada: MENTORIA_INTEGRACAO_SECRET ausente`);
    return;
  }
  try {
    await enfileirarLiberacao({
      chave: `${sale.platform}:${sale.orderId}`,
      saleId,
      plataforma: sale.platform,
      pedido: sale.orderId,
      produto: sale.productName,
      email: sale.buyer.email,
      nome: sale.buyer.name,
      telefone: sale.buyer.phone,
    });
  } catch (e) {
    console.error(`[liberacao] ${sale.platform}:${sale.orderId} falhou ao enfileirar: ${e instanceof Error ? e.message : e}`);
  }
}

/**
 * Venda lançada na mão pelo closer (um Pix na conta, por exemplo).
 *
 * Precisa existir separado porque `/api/vendas/manual` NÃO passa pelo
 * `upsertSale`: ela grava direto em `sales`. Sem isto, o comprador que o
 * closer lança na mão era o único que ficava sem acesso automático — e é
 * justamente o que acabou de fechar numa call.
 *
 * O portão é o mesmo, com uma diferença: aqui não existe "status mudou", e a
 * venda já nasce aprovada. O que decide é a data de pagamento — venda
 * retroativa, lançada hoje mas paga mês passado, não libera nada, porque o
 * acesso dela já foi dado na época.
 */
export async function talvezLiberarMentoriaManual(v: {
  plataforma: string; pedido: string; saleId: string; produto: string;
  line: Line; email: string | null; nome: string; telefone: string | null; pagaEm: string;
}) {
  if (v.line !== "MENTORIA" || !liberacaoConfigurada()) return;
  const pago = Date.parse(v.pagaEm);
  if (!Number.isFinite(pago) || Date.now() - pago > JANELA || pago > Date.now() + 86_400_000) {
    console.log(`[liberacao] ${v.plataforma}:${v.pedido} manual fora da janela: não libera`);
    return;
  }
  try {
    await enfileirarLiberacao({
      chave: `${v.plataforma}:${v.pedido}`,
      saleId: v.saleId,
      plataforma: v.plataforma,
      pedido: v.pedido,
      produto: v.produto,
      email: v.email,
      nome: v.nome,
      telefone: v.telefone,
    });
  } catch (e) {
    console.error(`[liberacao] ${v.plataforma}:${v.pedido} manual falhou ao enfileirar: ${e instanceof Error ? e.message : e}`);
  }
}

export type EstadoDaLiberacao = {
  configurada: boolean;
  endereco: string;
  liberadas: number;
  pendentes: number;
  manuais: number;
  desistidas: number;
  ultimoErro: string | null;
  recentes: { produto: string | null; email: string; estado: string; erro: string | null; quando: string }[];
};

/** O que a tela de Integrações mostra. E-mail sempre mascarado. */
export async function estadoDaLiberacao(): Promise<EstadoDaLiberacao> {
  await garantirFilaDeLiberacao();
  const { results } = await db().prepare(
    "SELECT estado, COUNT(*) AS n FROM liberacao_fila GROUP BY estado",
  ).all<{ estado: string; n: number }>();
  const por = new Map((results ?? []).map((r) => [r.estado, Number(r.n)]));

  const recentes = await db().prepare(
    `SELECT produto, email, estado, erro, COALESCE(liberado_em, criado_em) AS quando
       FROM liberacao_fila ORDER BY criado_em DESC LIMIT 10`,
  ).all<{ produto: string | null; email: string | null; estado: string; erro: string | null; quando: string }>();

  const ultimo = await db().prepare(
    "SELECT erro FROM liberacao_fila WHERE erro IS NOT NULL ORDER BY criado_em DESC LIMIT 1",
  ).first<{ erro: string }>();

  return {
    configurada: liberacaoConfigurada(),
    endereco: endereco(),
    liberadas: (por.get("liberado") ?? 0) + (por.get("ja_tinha_acesso") ?? 0) + (por.get("repetido") ?? 0),
    pendentes: por.get("pendente") ?? 0,
    manuais: por.get("manual") ?? 0,
    desistidas: por.get("desistiu") ?? 0,
    ultimoErro: ultimo?.erro ?? null,
    recentes: (recentes.results ?? []).map((r) => ({
      produto: r.produto,
      email: mascarar(r.email),
      estado: r.estado,
      erro: r.erro,
      quando: r.quando,
    })),
  };
}

/**
 * O que mostrar no card do lead: quando o acesso saiu, ou o que impediu.
 *
 * A busca é pelo e-mail porque é o que o card tem — o vínculo entre venda e
 * card é feito depois, na mão, quando o closer marca WIN.
 */
export type LiberacaoDoCard = { estado: string; quando: string | null; erro: string | null; passoEm: string | null };

export async function liberacaoPorEmail(emails: string[]): Promise<Map<string, LiberacaoDoCard>> {
  const mapa = new Map<string, LiberacaoDoCard>();
  const limpos = [...new Set(emails.map(normalizarEmail).filter((e) => e.includes("@")))];
  if (!limpos.length) return mapa;
  await garantirFilaDeLiberacao();

  /* Em lotes porque o D1 tem teto de variáveis por statement, e esta lista
     cresce com o número de cards na tela. */
  for (let i = 0; i < limpos.length; i += 50) {
    const lote = limpos.slice(i, i + 50);
    const { results } = await db().prepare(
      `SELECT email, estado, erro, passo_a_passo_em, COALESCE(liberado_em, criado_em) AS quando
         FROM liberacao_fila WHERE email IN (${lote.map(() => "?").join(",")})
         ORDER BY criado_em`,
    ).bind(...lote).all<{ email: string; estado: string; erro: string | null; passo_a_passo_em: string | null; quando: string }>();
    // A última linha de cada e-mail é a que vale: ordenado por criado_em, quem
    // escreve depois sobrepõe. O passo a passo é a exceção — ele sai uma vez
    // por PESSOA na prática, então a primeira data que existir fica.
    for (const r of results ?? []) {
      const antes = mapa.get(r.email);
      mapa.set(r.email, {
        estado: r.estado,
        quando: r.quando,
        erro: r.erro,
        passoEm: r.passo_a_passo_em ?? antes?.passoEm ?? null,
      });
    }
  }
  return mapa;
}
