// Métricas por SDR, por closer e da operação.
//
// A conta inteira mora em lib/metricas (função pura, testada). Aqui só entram
// três coisas: quem pode ver, qual período, e as vendas das plataformas que o
// documento do CRM não guarda.
//
// Quem é SDR ou closer vê a própria linha e mais nada — o recorte é feito aqui,
// no servidor, e não escondendo coluna na tela.
import { userFromRequest } from "@/lib/auth";
import { context } from "@/lib/server";
import { calcular, type VendaExterna } from "@/lib/metricas";
import { depoisDoReset, resetDe } from "@/lib/reset";
import { visibleState } from "@/lib/crm";
import { db } from "@/lib/d1";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

const DIA = 86_400_000;
const soData = (v: string | null, padrao: string) => (/^\d{4}-\d{2}-\d{2}/.test(v ?? "") ? (v as string) : padrao);

/** Vendas das plataformas que estão amarradas a um lead. É o que credita gente. */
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

export async function GET(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Faça login." }, 401);
    const ctx = await context(request);
    const { actor, state } = ctx;

    const url = new URL(request.url);
    const hoje = new Date().toISOString().slice(0, 10);
    const trintaDias = new Date(Date.now() - 30 * DIA).toISOString().slice(0, 10);
    const de = soData(url.searchParams.get("de"), trintaDias);
    const ate = soData(url.searchParams.get("ate"), hoje);
    const operacao = url.searchParams.get("operacao") || undefined;

    // Operação que a pessoa não acessa não vira filtro: viraria tela vazia com
    // cara de "não vendeu nada".
    if (operacao && !actor.isOwner && !actor.projects.includes(operacao)) {
      return json({ error: "Operação fora do seu acesso." }, 403);
    }

    const filtro = { de: `${de}T00:00:00.000Z`, ate: `${ate}T23:59:59.999Z`, operacao };
    // A conta roda sobre o estado JÁ FILTRADO para quem pediu. Sem isso, o SDR
    // veria o próprio número calculado em cima do funil da equipe inteira —
    // taxa de conversão sobre lead que não é dele. `visibleState` é o mesmo
    // filtro do quadro, então métrica e pipeline nunca divergem.
    /* `depoisDoReset` é o que faz o painel começar do zero quando a operação é
       zerada: ele tira o que foi arquivado e o que nasceu antes da data de
       início. A VENDA continua inteira na Visão geral e no Financeiro — o que
       zera é a conta do trabalho, não o dinheiro que entrou. */
    const visivel = depoisDoReset(visibleState(state, actor));
    const m = calcular(visivel, await vendasDeLeads(de, ate), filtro);

    // Só o dono do CRM vê a equipe. O cargo de Administrador saiu daqui em
    // 20/11: Caio e Kaio o têm no cadastro e enxergam como Closer e como SDR.
    /* A data do corte vai junto com o número para a tela poder DIZER de onde a
       contagem começa. Sem isso, quem abre o painel no dia seguinte a um reset
       vê zero e conclui que o CRM quebrou — foi o que aconteceu em 03/12. */
    const metricasDesde = resetDe(state)?.em ?? null;

    const gestao = actor.isOwner;
    if (gestao) {
      return json({ ...m, metricasDesde, escopo: "equipe", de, ate, operacoes: state.projects.filter((p) => actor.isOwner || actor.projects.includes(p)) });
    }

    // Vendedor vê o próprio número. O ranking da equipe, o funil e a comissão
    // dos outros não são dele.
    const meu = (id: string) => id === actor.id;
    return json({
      ...m,
      sdrs: m.sdrs.filter((s) => meu(s.id)),
      closers: m.closers.filter((c) => meu(c.id)),
      origens: [],
      leadsParados: m.leadsParados.filter((l) => l.dono === actor.name),
      comissoes: { ...m.comissoes, linhas: m.comissoes.linhas.filter((l) => meu(l.id)), totalCents: m.comissoes.linhas.filter((l) => meu(l.id)).reduce((n, l) => n + l.valorCents, 0) },
      totais: { leads: 0, wins: 0, valorCents: 0, estornadoCents: 0 },
      escopo: "proprio",
      metricasDesde,
      de, ate,
      operacoes: state.projects.filter((p) => actor.projects.includes(p)),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "falha";
    if (msg === "AUTH_REQUIRED") return json({ error: "Faça login." }, 401);
    if (msg === "TELA_NEGADA") return json({ error: "Sem acesso a esta tela." }, 403);
    return json({ error: msg }, 500);
  }
}
