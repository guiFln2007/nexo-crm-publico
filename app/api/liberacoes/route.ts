// Estado da liberação de acesso, por e-mail. É o que o card do lead mostra.
//
// Esta rota NÃO chama `context()`: ele carrega o documento inteiro do CRM
// (meio megabyte) e aqui isso rodaria a cada abertura do pipeline, por aba.
// É o mesmo cuidado de `vendas/recentes` — foi leitura demais do D1 que
// derrubou o banco em 20/11.
//
// A tabela `liberacao_fila` tem uma linha por venda de mentoria: algumas
// dezenas. Devolver ela inteira custa menos do que receber e casar a lista de
// e-mails dos cards a cada chamada.
//
// O e-mail vai inteiro de propósito: é a CHAVE que o card usa para casar com
// o contato. Quem já pode ver o pipeline já vê o e-mail do lead.
import { userFromRequest } from "@/lib/auth";
import { db } from "@/lib/d1";
import { garantirFilaDeLiberacao } from "@/lib/integracoes/liberar-mentoria";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);

  await garantirFilaDeLiberacao();
  const { results } = await db().prepare(
    `SELECT email, estado, erro, passo_a_passo_em,
            COALESCE(liberado_em, criado_em) AS quando
       FROM liberacao_fila
      WHERE email IS NOT NULL
      ORDER BY criado_em`,
  ).all<{ email: string; estado: string; erro: string | null; passo_a_passo_em: string | null; quando: string }>();

  /* Uma entrada por e-mail. A última venda manda no estado; a data do passo a
     passo é a primeira que existir, porque o roteiro sai uma vez por pessoa
     na prática e a segunda venda dela devolve "já enviado". */
  const por: Record<string, { estado: string; quando: string; erro: string | null; passoEm: string | null }> = {};
  for (const r of results ?? []) {
    por[r.email] = {
      estado: r.estado,
      quando: r.quando,
      erro: r.erro,
      passoEm: r.passo_a_passo_em ?? por[r.email]?.passoEm ?? null,
    };
  }
  return json({ liberacoes: por });
}
