/**
 * GET /api/formularios: o painel da tela Aquisição > Formulários.
 *
 * Traz nome, telefone e e-mail de quem preencheu, então o gate é o da tela
 * (`forms`: dono, Administrador e Gestor), conferido aqui de novo, e cada
 * pessoa só vê as operações a que tem acesso.
 */
import { context } from "@/lib/server";
import { podeVerTela } from "@/lib/telas";
import { montarPainel } from "@/lib/formularios";
import { lerRespostas } from "@/lib/formularios-respostas";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  try {
    const { actor, state } = await context(request);
    if (!podeVerTela("forms", actor)) return json({ error: "Só a gestão vê os formulários." }, 403);
    const operacao = new URL(request.url).searchParams.get("operacao") || undefined;
    if (operacao && !actor.isOwner && !actor.projects.includes(operacao)) return json({ error: "Operação fora do seu acesso." }, 403);
    const painel = montarPainel(await lerRespostas(), state, actor, operacao);
    return json(painel);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "AUTH_REQUIRED") return json({ error: "Faça login." }, 401);
    if (msg === "TELA_NEGADA") return json({ error: "Só a gestão vê os formulários." }, 403);
    return json({ error: "Não foi possível carregar os formulários." }, 500);
  }
}
