// O resumo das 22h: cada pessoa recebe o número DELA, do dia que está acabando.
//
// Roda no cron `0 1 * * *` — 01:00 UTC, que é 22:00 em Brasília. O dia do
// resumo é o dia de Brasília naquele instante, e não a data UTC: à 01:00 UTC
// de 15/12 o relógio de São Paulo marca 22:00 de 14/12, e é o 14/12 que a
// pessoa quer ver.
//
// Três resumos diferentes, porque três papéis olham para coisas diferentes:
//
//   SDR     leads novos, contatos, calls marcadas
//   Closer  calls feitas, no-show, vendas
//   Dono    o total da equipe
//
// Quem acumula papéis (Caio e Kaio são Administradores que atuam como closer e
// como SDR) recebe as linhas dos papéis que exerce, numa mensagem só: dois
// avisos no mesmo segundo viram um só na bandeja do celular e o segundo
// sumiria.
//
// **O corte das métricas vale aqui.** O resumo usa `depoisDoReset`, igual ao
// painel: se o número da tela começa em 14/12, o da notificação também. Um
// resumo que conta o que o painel não conta é um resumo que ninguém confere.
import { env } from "cloudflare:workers";
import { db } from "./d1";
import { calcular, type VendaExterna } from "./metricas";
import { depoisDoReset } from "./reset";
import { avisarPessoa, pushConfigurado } from "./push";
import type { State } from "./crm";

const FUSO_PADRAO = "America/Sao_Paulo";

/** O dia civil de Brasília no instante dado, como `YYYY-MM-DD`. */
export function diaNoFuso(ts: number, timeZone = FUSO_PADRAO): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(ts));
  const v = Object.fromEntries(p.map((x) => [x.type, x.value])) as Record<string, string>;
  return `${v.year}-${v.month}-${v.day}`;
}

async function estadoDoWorkspace(): Promise<State | null> {
  /* Uma leitura do documento inteiro, uma vez por dia. O aviso de call lê por
     `json_each` porque roda a cada minuto; aqui o documento todo sai mais
     barato do que oito consultas recortadas. */
  const linha = await db().prepare("SELECT data FROM crm_workspaces WHERE id = 'main'").first<{ data: unknown }>();
  if (!linha?.data) return null;
  const cru = typeof linha.data === "string" ? JSON.parse(linha.data) : linha.data;
  return cru as State;
}

async function vendasDoDia(dia: string): Promise<VendaExterna[]> {
  const { results } = await db().prepare(
    `SELECT deal_id, platform, line, gross_cents, paid_at, refunded_at, chargeback_at
       FROM sales
      WHERE deal_id IS NOT NULL AND deal_id <> ''
        AND paid_at >= ? AND paid_at <= ?`,
  ).bind(`${dia}T00:00:00.000Z`, `${dia}T23:59:59.999Z`).all<Record<string, unknown>>();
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

const plural = (n: number, um: string, muitos: string) => `${n} ${n === 1 ? um : muitos}`;
const dinheiro = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export type ResumoDeUma = { email: string; nome: string; titulo: string; texto: string };

/**
 * As linhas de cada pessoa. Separado do envio para o teste poder conferir o
 * texto sem tocar em push nenhum.
 */
export function montarResumos(state: State, vendas: VendaExterna[], dia: string): ResumoDeUma[] {
  const visivel = depoisDoReset(state);
  const m = calcular(visivel, vendas, { de: `${dia}T00:00:00.000Z`, ate: `${dia}T23:59:59.999Z` });

  // Leads novos por dono: o tipo da métrica de SDR não traz "quantos nasceram
  // hoje", e é a primeira coisa que o SDR quer saber.
  const novosPorDono = new Map<string, number>();
  for (const d of visivel.deals) {
    if (!d.createdAt || d.createdAt.slice(0, 10) !== dia) continue;
    for (const id of new Set([d.ownerId, d.sdrId].filter(Boolean) as string[])) {
      novosPorDono.set(id, (novosPorDono.get(id) ?? 0) + 1);
    }
  }

  const porSdr = new Map(m.sdrs.map((s) => [s.id, s]));
  const porCloser = new Map(m.closers.map((c) => [c.id, c]));
  const saida: ResumoDeUma[] = [];

  for (const membro of state.members) {
    if (!membro.active || !membro.email) continue;
    const linhas: string[] = [];

    const comoSdr = porSdr.get(membro.id);
    const novos = novosPorDono.get(membro.id) ?? 0;
    if (comoSdr || novos) {
      linhas.push(`${plural(novos, "lead novo", "leads novos")}, ${plural(comoSdr?.conversas ?? 0, "contato", "contatos")}, ${plural(comoSdr?.callsMarcadas ?? 0, "call marcada", "calls marcadas")}`);
    }

    const comoCloser = porCloser.get(membro.id);
    if (comoCloser) {
      linhas.push(`${plural(comoCloser.callsFeitas, "call feita", "calls feitas")}, ${plural(comoCloser.noShow, "no-show", "no-shows")}, ${plural(comoCloser.wins, "venda", "vendas")}${comoCloser.valorVendidoCents ? ` (${dinheiro(comoCloser.valorVendidoCents)})` : ""}`);
    }

    /* O dono vê o total da equipe. Ele também pode ter linha de SDR ou de
       closer, e nesse caso as três entram: o que ele fez e o que a casa fez. */
    const ehDono = membro.id === state.ownerId || membro.role === "Administrador";
    if (ehDono) {
      linhas.push(`Equipe: ${plural(m.funil.leads, "lead", "leads")}, ${plural(m.funil.callsFeitas, "call feita", "calls feitas")}, ${plural(m.totais.wins, "venda", "vendas")}${m.totais.valorCents ? ` · ${dinheiro(m.totais.valorCents)}` : ""}`);
    }

    // Dia sem nenhum movimento não vira notificação: aviso que diz "0, 0, 0"
    // todo dia é aviso que a pessoa desliga.
    if (!linhas.length) continue;
    const vazio = linhas.every((l) => /^(0 |Equipe: 0 )/.test(l) && !/[1-9]/.test(l));
    if (vazio) continue;

    saida.push({
      email: membro.email,
      nome: membro.name,
      titulo: `Seu dia · ${dia.slice(8, 10)}/${dia.slice(5, 7)}`,
      texto: linhas.join(" · "),
    });
  }
  return saida;
}

export async function mandarResumoDiario(agora = Date.now()) {
  if (!pushConfigurado()) return { pulado: "VAPID não configurado" };
  const state = await estadoDoWorkspace();
  if (!state) return { pulado: "workspace não encontrado" };

  const fuso = state.settings?.timezone || FUSO_PADRAO;
  const dia = diaNoFuso(agora, fuso);
  const resumos = montarResumos(state, await vendasDoDia(dia), dia);

  const host = (env as unknown as Record<string, string | undefined>).APP_PUBLIC_HOST || "nexo-crm.nexoborba.workers.dev";
  void host;

  let enviados = 0, semAparelho = 0, falhas = 0;
  for (const r of resumos) {
    try {
      /* Mesma `tag` todo dia: o resumo de hoje substitui o de ontem na bandeja
         em vez de empilhar sete linhas na semana. */
      const envio = await avisarPessoa(r.email, { titulo: r.titulo, texto: r.texto, url: "/?tela=metricas", tag: "resumo-do-dia" });
      if (envio.enviados > 0) enviados += envio.enviados; else semAparelho += 1;
      falhas += envio.falhas;
    } catch { falhas += 1; }
  }
  return { dia, pessoas: resumos.length, enviados, semAparelho, falhas };
}
