// Leitura do CRM pelo escritório da AXO. Só GET, só token, só número.
//
// POR QUE NÃO REUSAR /api/metricas E /api/desempenho
// As duas exigem sessão de navegador (`userFromRequest` lê cookie). O
// escritório não é um navegador logado: é um processo que roda na máquina e
// pergunta. Dar um cookie de dono a ele seria dar acesso de ESCRITA ao CRM
// inteiro, porque o mesmo cookie abre o POST de /api/crm. O token daqui não
// abre nada além desta rota, e esta rota não tem POST.
//
// O QUE ELA NÃO FAZ, e é de propósito:
//   - não escreve nada, nem a criação preguiçosa de tabela que outras rotas
//     fazem. Se `liberacao_fila` não existir, o bloco volta vazio e diz isso;
//     criar tabela a partir de uma leitura é como o escritório ganharia poder
//     de escrita sem ninguém decidir isso.
//   - não devolve o documento do CRM. Devolve CONTAGEM e as poucas linhas que
//     a tela precisa. O documento tem meio megabyte e todo o histórico de
//     conversa de todo lead; o painel da sala não precisa de nada disso.
//   - não aceita filtro de operação nem de pessoa. Quem lê aqui é o dono.
//
// O recorte de PII é o mais estreito que ainda deixa a tela útil: nome e
// primeira letra do domínio do e-mail nas liberações (é o que identifica a
// pessoa na hora de reenviar), e NADA de telefone, documento ou texto de
// conversa. O escritório não registra em log o que vem daqui.
import { env } from "cloudflare:workers";
import { db } from "@/lib/d1";
import { calcular, type VendaExterna } from "@/lib/metricas";
import { calcularDesempenho } from "@/lib/desempenho";
import { depoisDoReset } from "@/lib/reset";
import { upgradeState } from "@/lib/operations";
import { visibleState } from "@/lib/crm";
import type { State, Actor } from "@/lib/crm";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) =>
  Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

const DIA = 86_400_000;
const dia = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Comparação de tempo constante, para o token não vazar pelo relógio. */
function mesmoToken(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

/* Ator de leitura do dono.
   `visibleState` existe para ESCONDER coisa de quem não é dono; aqui quem
   pergunta É o dono, então o estado entra inteiro e o recorte acontece na
   montagem da resposta, logo abaixo. Montar um ator falso de SDR só para
   passar pelo filtro daria um número menor e errado. */
const DONO: Actor = {
  isOwner: true, projects: [], id: "hub", name: "Escritório AXO",
  role: "Administrador",
  allLeads: true, finance: true, export: true,
};

/* Líquido das vendas amarradas a lead, no formato de `lib/desempenho`.
   `operacaoCents` é net + partner — o caixa da operação, que é a base da
   comissão. São dois números diferentes na mesma venda. */
async function dinheiroDosLeads(de: string, ate: string) {
  const { results } = await db().prepare(
    `SELECT id, deal_id, net_cents, partner_cents, paid_at
       FROM sales
      WHERE deal_id IS NOT NULL AND deal_id <> ''
        AND archived_at IS NULL AND status = 'aprovada'
        AND paid_at IS NOT NULL AND paid_at >= ? AND paid_at <= ?`,
  ).bind(`${de}T00:00:00.000Z`, `${ate}T23:59:59.999Z`).all<Record<string, unknown>>();

  return results.map((r) => ({
    saleId: String(r.id ?? ""),
    dealId: (r.deal_id as string | null) ?? null,
    netCents: Number(r.net_cents ?? 0),
    operacaoCents: Number(r.net_cents ?? 0) + Number(r.partner_cents ?? 0),
    paidAt: (r.paid_at as string | null) ?? null,
  }));
}

/** Vendas amarradas a um lead. É o que credita SDR e closer. */
async function vendasDeLeads(de: string, ate: string): Promise<VendaExterna[]> {
  const { results } = await db().prepare(
    `SELECT deal_id, platform, line, gross_cents, paid_at, refunded_at, chargeback_at
       FROM sales
      WHERE deal_id IS NOT NULL AND deal_id <> ''
        AND (paid_at IS NULL OR paid_at <= ?)
        AND (paid_at IS NULL OR paid_at >= ?)`,
  ).bind(`${ate}T23:59:59.999Z`, `${de}T00:00:00.000Z`).all<Record<string, unknown>>();

  return results.map((r) => ({
    dealId: (r.deal_id as string | null) ?? null,
    platform: String(r.platform ?? ""),
    line: String(r.line ?? ""),
    grossCents: Number(r.gross_cents ?? 0),
    paidAt: (r.paid_at as string | null) ?? null,
    refundedAt: (r.refunded_at as string | null) ?? null,
    chargebackAt: (r.chargeback_at as string | null) ?? null,
  }));
}

/* Dinheiro da janela, por plataforma.
   Só `aprovada`: pendente não é venda e reembolsada deixou de ser. A conta sai
   do SQL e não do documento porque o documento não guarda dinheiro de
   plataforma — é a mesma divisão que /api/desempenho já faz. */
async function faturamento(desde: string) {
  const { results } = await db().prepare(
    `SELECT platform, COUNT(*) AS n,
            SUM(gross_cents) AS bruto, SUM(net_cents) AS liquido
       FROM sales
      WHERE status = 'aprovada' AND archived_at IS NULL AND paid_at >= ?
      GROUP BY platform`,
  ).bind(`${desde}T00:00:00.000Z`).all<Record<string, unknown>>();

  const linhas = results.map((r) => ({
    plataforma: String(r.platform ?? ""),
    n: Number(r.n ?? 0),
    brutoCents: Number(r.bruto ?? 0),
    liquidoCents: Number(r.liquido ?? 0),
  }));
  return {
    n: linhas.reduce((s, l) => s + l.n, 0),
    brutoCents: linhas.reduce((s, l) => s + l.brutoCents, 0),
    liquidoCents: linhas.reduce((s, l) => s + l.liquidoCents, 0),
    porPlataforma: linhas.sort((a, b) => b.liquidoCents - a.liquidoCents),
  };
}

/* Liberação de acesso. Leitura pura: se a tabela não existe, volta vazia com
   `existe: false` em vez de criá-la. */
async function liberacoes() {
  try {
    const { results } = await db().prepare(
      `SELECT estado, plataforma, produto, nome, email, tentativas, erro,
              criado_em, liberado_em, passo_a_passo_em
         FROM liberacao_fila
        ORDER BY criado_em DESC
        LIMIT 200`,
    ).all<Record<string, unknown>>();

    const linhas = results.map((r) => {
      const email = String(r.email ?? "");
      const [user, dominio] = email.split("@");
      return {
        estado: String(r.estado ?? ""),
        plataforma: String(r.plataforma ?? ""),
        produto: String(r.produto ?? ""),
        nome: String(r.nome ?? ""),
        // chave de reenvio, sem o endereço inteiro
        email: dominio ? `${user.slice(0, 3)}***@${dominio}` : "",
        tentativas: Number(r.tentativas ?? 0),
        erro: (r.erro as string | null) ?? null,
        criadoEm: (r.criado_em as string | null) ?? null,
        liberadoEm: (r.liberado_em as string | null) ?? null,
        passoAPassoEm: (r.passo_a_passo_em as string | null) ?? null,
      };
    });

    const porEstado: Record<string, number> = {};
    for (const l of linhas) porEstado[l.estado] = (porEstado[l.estado] ?? 0) + 1;
    return { existe: true, porEstado, linhas };
  } catch {
    return { existe: false, porEstado: {}, linhas: [] as never[] };
  }
}

export async function GET(request: Request) {
  const esperado = (env as unknown as Record<string, string | undefined>).HUB_READ_TOKEN ?? "";
  if (!esperado) return json({ error: "HUB_READ_TOKEN não configurado." }, 503);

  const recebido = (request.headers.get("x-nexo-hub-token") ?? "").trim();
  if (!mesmoToken(recebido, esperado)) return json({ error: "não autorizado" }, 401);

  try {
    const banco = db();
    const linha = await banco
      .prepare("SELECT data, owner_id, revision FROM crm_workspaces WHERE id = 'main'")
      .first<{ data: string; owner_id: string; revision: number }>();
    if (!linha) return json({ error: "workspace não encontrado" }, 404);

    const cru = upgradeState(JSON.parse(linha.data) as State, linha.owner_id);

    /* DOIS ESTADOS, e a diferença não é estilo.
       `wonAt` NÃO é campo gravado: `visibleState` o deriva da venda ativa do
       lead. Lendo o estado cru, todo fechamento feito na mão sai das métricas
       em silêncio — a conta roda, o número só vem menor. Por isso as métricas
       usam o estado visível, igual a /api/metricas.
       Já `lib/desempenho` conta pelo HISTÓRICO do card e não olha `wonAt`:
       ele recebe o cru depois do reset, igual a /api/desempenho. Trocar um
       pelo outro aqui mudaria número de gente. */
    const visivel = depoisDoReset(visibleState(cru, DONO));
    const state = depoisDoReset(cru);

    const agora = Date.now();
    const hoje = dia(agora);
    const de30 = dia(agora - 30 * DIA);

    const m = calcular(visivel, await vendasDeLeads(de30, hoje), {
      de: `${de30}T00:00:00.000Z`,
      ate: `${hoje}T23:59:59.999Z`,
    });

    /* `calcularDesempenho` recebe data PURA e acrescenta a hora por dentro;
       `calcular` (métricas) recebe o ISO completo. As duas convenções são as
       que as rotas existentes já usam, e trocá-las aqui silenciaria um
       período inteiro. */
    const d = calcularDesempenho(state, await dinheiroDosLeads(de30, hoje), { de: de30, ate: hoje });

    /* Pipeline por etapa: contagem do quadro AGORA.
       Convive com `m.funil`, que conta pelo histórico, e as duas vão divergir
       de propósito — a diferença entre "está hoje em Call feita" e "passou por
       Call feita no período" é exatamente o que `lib/desempenho` documenta. A
       tela mostra as duas com nomes diferentes. */
    const porEtapa: Record<string, number> = {};
    // `visibleState` já tirou a lixeira; contar o cru traria card excluído.
    for (const deal of visivel.deals ?? []) {
      porEtapa[deal.stage] = (porEtapa[deal.stage] ?? 0) + 1;
    }

    const [vendasHoje, vendasSemana, vendasMes] = await Promise.all([
      faturamento(hoje),
      faturamento(dia(agora - 7 * DIA)),
      faturamento(dia(agora - 30 * DIA)),
    ]);

    return json({
      lidoEm: new Date().toISOString(),
      revision: linha.revision,
      periodo: { de: de30, ate: hoje },
      vendas: { hoje: vendasHoje, semana: vendasSemana, mes: vendasMes },
      pipeline: { porEtapa, funilDoPeriodo: m.funil },
      leadsParados: m.leadsParados,
      origens: m.origens,
      sdrs: m.sdrs,
      closers: m.closers,
      equipe: { closers: d.closers, sdrs: d.sdrs },
      liberacoes: await liberacoes(),
    });
  } catch (e) {
    // A mensagem do erro vai para quem tem o token, não para log.
    return json({ error: e instanceof Error ? e.message : "erro inesperado" }, 500);
  }
}
