// Faturamento da empresa no dia e no mês.
//
// É o único número do CRM que todo mundo da equipe vê, e por isso mora numa
// rota só dele: o resto é individual, e misturar as duas coisas na mesma
// resposta acabaria vazando o que é de cada um.
//
// A conta é `SUM` no D1, sobre o índice de `paid_at`. Não carrega o documento
// do CRM nem lista venda nenhuma — depois da queda de 20/11, rota que a tela
// chama em laço não pode ler meio megabyte por requisição.
import { userFromRequest } from "@/lib/auth";
import { db } from "@/lib/d1";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

/** Começo do dia e do mês em Brasília, no ISO em UTC que o banco guarda. */
export function janelas(agora = new Date()) {
  // Brasília é UTC-3 o ano inteiro desde o fim do horário de verão.
  const brasilia = new Date(agora.getTime() - 3 * 3_600_000);
  const dia = brasilia.toISOString().slice(0, 10);
  const mes = `${dia.slice(0, 7)}-01`;
  // Meia-noite de Brasília é 03:00 UTC do mesmo dia.
  return { dia: `${dia}T03:00:00.000Z`, mes: `${mes}T03:00:00.000Z`, hoje: dia };
}

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);

  const { dia, mes, hoje } = janelas();
  const linha = await db().prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN paid_at >= ?1 THEN gross_cents END), 0) AS bruto_dia,
       COALESCE(SUM(CASE WHEN paid_at >= ?1 THEN net_cents END), 0)   AS liquido_dia,
       COUNT(CASE WHEN paid_at >= ?1 THEN 1 END)                      AS vendas_dia,
       COALESCE(SUM(gross_cents), 0)                                  AS bruto_mes,
       COALESCE(SUM(net_cents), 0)                                    AS liquido_mes,
       COUNT(*)                                                       AS vendas_mes
     FROM sales
     WHERE status = 'aprovada' AND archived_at IS NULL AND paid_at IS NOT NULL AND paid_at >= ?2`,
  ).bind(dia, mes).first<Record<string, number>>();

  return json({
    hoje,
    dia: {
      brutoCents: Number(linha?.bruto_dia ?? 0),
      liquidoCents: Number(linha?.liquido_dia ?? 0),
      vendas: Number(linha?.vendas_dia ?? 0),
    },
    mes: {
      brutoCents: Number(linha?.bruto_mes ?? 0),
      liquidoCents: Number(linha?.liquido_mes ?? 0),
      vendas: Number(linha?.vendas_mes ?? 0),
    },
  });
}
