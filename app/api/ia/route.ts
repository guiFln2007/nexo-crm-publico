// A IA do CRM: pergunta em português, resposta com número do próprio banco.
//
// Estrutura montada, chave ainda não. Sem `ANTHROPIC_API_KEY` o endpoint
// responde 503 dizendo exatamente o que falta — nunca inventa resposta nem
// finge que funcionou.
//
// Só admin entra. A IA enxerga a operação inteira, incluindo dinheiro; dar
// isso a um papel de vendas seria abrir o financeiro pela porta dos fundos.
//
// O log guarda a pergunta, qual ferramenta rodou e quantos tokens custou.
// Nunca o conteúdo que voltou do banco: o combinado é que dado de cliente não
// aparece em log, e agregado também não precisa estar lá.
import { env } from "cloudflare:workers";
import { userFromRequest } from "@/lib/auth";
import { context } from "@/lib/server";
import { ehAdmin } from "@/lib/telas";
import { db } from "@/lib/d1";
import { FERRAMENTAS, INSTRUCAO, executar, type Contexto } from "@/lib/ia/ferramentas";
import type { VendaExterna } from "@/lib/metricas";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

const MODELO = "claude-sonnet-5";
const MAX_VOLTAS = 4; // pergunta → ferramenta → resposta, com folga

/** O formato de ferramenta que a API da Anthropic espera. */
const comoAnthropic = () => FERRAMENTAS.map((f) => ({
  name: f.nome,
  description: f.descricao,
  input_schema: {
    type: "object",
    properties: Object.fromEntries(Object.entries(f.entrada).map(([k, v]) => [k, { type: v.tipo, description: v.descricao }])),
    required: Object.entries(f.entrada).filter(([, v]) => v.obrigatorio).map(([k]) => k),
  },
}));

async function montarContexto(state: Contexto["state"]): Promise<Contexto> {
  const [vendas, linhas, produtos] = await Promise.all([
    db().prepare(
      `SELECT deal_id, platform, line, gross_cents, paid_at, refunded_at, chargeback_at
         FROM sales WHERE deal_id IS NOT NULL AND deal_id <> ''`).all<Record<string, unknown>>(),
    db().prepare(
      `SELECT line, platform, COUNT(*) vendas, SUM(CASE WHEN paid_at IS NOT NULL THEN 1 ELSE 0 END) pagas,
              COALESCE(SUM(CASE WHEN paid_at IS NOT NULL THEN gross_cents ELSE 0 END),0) bruto
         FROM sales GROUP BY line, platform`).all<Record<string, unknown>>(),
    db().prepare(
      `SELECT p.name, p.line, p.platform,
              (SELECT COUNT(*) FROM sales s WHERE s.platform=p.platform AND s.product_external_id=p.external_id) vendas,
              (SELECT COALESCE(SUM(gross_cents),0) FROM sales s WHERE s.platform=p.platform AND s.product_external_id=p.external_id AND s.paid_at IS NOT NULL) bruto
         FROM products p ORDER BY vendas DESC`).all<Record<string, unknown>>(),
  ]);

  const vendasDeLeads: VendaExterna[] = vendas.results.map((r) => ({
    dealId: (r.deal_id as string | null) ?? null,
    platform: String(r.platform ?? ""), line: String(r.line ?? ""),
    grossCents: Number(r.gross_cents ?? 0), paidAt: (r.paid_at as string | null) ?? null,
    refundedAt: (r.refunded_at as string | null) ?? null, chargebackAt: (r.chargeback_at as string | null) ?? null,
  }));

  return {
    state, vendasDeLeads,
    vendasPorLinha: linhas.results.map((r) => ({
      line: String(r.line), platform: String(r.platform),
      vendas: Number(r.vendas ?? 0), pagas: Number(r.pagas ?? 0), brutoCents: Number(r.bruto ?? 0),
    })),
    produtos: produtos.results.map((r) => ({
      nome: String(r.name), operacao: String(r.line), plataforma: String(r.platform),
      vendas: Number(r.vendas ?? 0), brutoCents: Number(r.bruto ?? 0),
    })),
  };
}

export async function GET(request: Request) {
  // Status, para a tela saber o que mostrar antes de alguém digitar.
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Faça login." }, 401);
    const ctx = await context(request);
    if (!ehAdmin(ctx.actor)) return json({ error: "A IA é da administração." }, 403);
    const chave = (env as unknown as Record<string, string | undefined>).ANTHROPIC_API_KEY;
    return json({
      pronta: !!chave,
      modelo: MODELO,
      ferramentas: FERRAMENTAS.map((f) => ({ nome: f.nome, descricao: f.descricao })),
      falta: chave ? null : "ANTHROPIC_API_KEY",
    });
  } catch (e) { return erro(e); }
}

export async function POST(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Faça login." }, 401);
    const ctx = await context(request);
    if (!ehAdmin(ctx.actor)) return json({ error: "A IA é da administração." }, 403);

    const chave = (env as unknown as Record<string, string | undefined>).ANTHROPIC_API_KEY;
    if (!chave) {
      return json({
        error: "A IA ainda não tem chave.",
        comoResolver: "Crie a chave em console.anthropic.com → API Keys e suba com: npx wrangler secret put ANTHROPIC_API_KEY (e a mesma linha no .dev.vars, para a máquina local).",
      }, 503);
    }

    const body = await request.json().catch(() => ({})) as { pergunta?: string };
    const pergunta = String(body.pergunta ?? "").trim().slice(0, 2000);
    if (pergunta.length < 3) return json({ error: "Escreva a pergunta." }, 400);

    const dados = await montarContexto(ctx.state);
    const mensagens: Record<string, unknown>[] = [{ role: "user", content: pergunta }];
    const usadas: string[] = [];

    for (let volta = 0; volta < MAX_VOLTAS; volta++) {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": chave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODELO, max_tokens: 1200, system: INSTRUCAO, tools: comoAnthropic(), messages: mensagens }),
      });
      if (!r.ok) return json({ error: `A IA respondeu ${r.status}.` }, 502);
      const resposta = await r.json() as { content: { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[]; stop_reason?: string; usage?: Record<string, number> };

      const chamadas = resposta.content.filter((c) => c.type === "tool_use");
      if (!chamadas.length) {
        const texto = resposta.content.filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
        // Log sem conteúdo: só o que foi perguntado e o que rodou.
        console.log(`ia: "${pergunta.slice(0, 80)}" · ferramentas: ${usadas.join(", ") || "nenhuma"} · tokens: ${resposta.usage?.output_tokens ?? "?"}`);
        return json({ resposta: texto, ferramentas: usadas });
      }

      mensagens.push({ role: "assistant", content: resposta.content });
      mensagens.push({
        role: "user",
        content: chamadas.map((c) => {
          usadas.push(String(c.name));
          return {
            type: "tool_result", tool_use_id: c.id,
            content: JSON.stringify(executar(String(c.name), c.input ?? {}, dados)),
          };
        }),
      });
    }

    return json({ error: "A IA ficou dando voltas sem concluir. Reformule a pergunta." }, 504);
  } catch (e) { return erro(e); }
}

function erro(e: unknown) {
  const m = e instanceof Error ? e.message : "falha";
  if (m === "AUTH_REQUIRED") return json({ error: "Faça login." }, 401);
  if (m === "TELA_NEGADA") return json({ error: "Sem acesso." }, 403);
  return json({ error: m }, 500);
}
