// A porta da página pública `/vagas` (recrutamento de SDR e Closer).
//
// Mesmas travas da `/aplicacao`, na mesma ordem: corpo pequeno e `Origin` do
// próprio CRM; campo isca e tempo mínimo (robô recebe "ok" e nada é gravado);
// limite por IP, guardado como hash. Depois disso a candidatura entra na base
// `candidatos` — NUNCA no documento do CRM, no pipeline ou nas métricas — e o
// aviso vai para o dono e os Administradores.
//
// Nada da pessoa vai para o log: nem nome, nem telefone, nem e-mail.
//
// MODO DE TESTE NO AR: com `x-nexo-form-token` válido, `x-nexo-teste-push:
// <e-mail>` manda o aviso SÓ para essa pessoa (que tem de estar entre quem
// receberia). Sem token o cabeçalho é recusado.
import { env } from "cloudflare:workers";
import { db } from "@/lib/d1";
import { registrarCandidato } from "@/lib/candidatos";
import { mesmoToken } from "@/lib/formulario";
import { normalizarHost } from "@/lib/host";
import { dentroDoLimite, ipDoPedido } from "@/lib/limite-envios";
import { avisarPessoa, pushConfigurado } from "@/lib/push";
import { avisoDaCandidatura, lerCandidatura, quemAvisarVagas } from "@/lib/vagas";
import type { State } from "@/lib/crm";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "no-store" } });

const LIMITE_POR_HORA = 5;
const TEMPO_MINIMO_MS = 8000;

export async function POST(request: Request) {
  const texto = await request.text();
  if (texto.length > 64_000) return json({ error: "Envio grande demais." }, 413);

  const origem = request.headers.get("origin");
  let hostDaOrigem = "";
  try { hostDaOrigem = origem ? normalizarHost(new URL(origem).host) : ""; } catch { /* inválida */ }
  if (!hostDaOrigem || hostDaOrigem !== normalizarHost(new URL(request.url).host)) {
    return json({ error: "Origem não autorizada." }, 403);
  }

  const testePush = (request.headers.get("x-nexo-teste-push") ?? "").trim().toLowerCase();
  if (testePush) {
    const esperado = (env as unknown as Record<string, string | undefined>).FORM_TOKEN ?? "";
    if (!mesmoToken((request.headers.get("x-nexo-form-token") ?? "").trim(), esperado)) {
      return json({ error: "Token inválido." }, 401);
    }
  }

  let corpo: Record<string, unknown>;
  try { corpo = JSON.parse(texto); } catch { return json({ error: "Corpo inválido." }, 400); }

  const isca = typeof corpo.site === "string" && corpo.site.trim() !== "";
  const tempo = typeof corpo.t === "number" ? corpo.t : 0;
  if (isca || tempo < TEMPO_MINIMO_MS) return json({ ok: true });

  if (!(await dentroDoLimite("vagas", ipDoPedido(request), LIMITE_POR_HORA))) {
    return json({ error: "Muitos envios seguidos. Tente de novo em uma hora." }, 429);
  }

  const lido = lerCandidatura(corpo);
  if (!lido.ok) return json({ error: lido.motivo }, 422);
  const c = lido.dados;
  const id = await registrarCandidato(c);

  // ----- daqui para baixo nada pode derrubar a resposta: a candidatura já entrou -----
  let avisados = 0, elegiveis = 0;
  try {
    if (pushConfigurado()) {
      const linha = await db().prepare("SELECT data FROM crm_workspaces WHERE id = 'main'").first<{ data: string }>();
      const state = linha ? (JSON.parse(linha.data) as State) : null;
      const todos = state ? quemAvisarVagas(state) : [];
      elegiveis = todos.length;
      const destino = testePush ? todos.filter((p) => p.email.trim().toLowerCase() === testePush) : todos;
      const aviso = avisoDaCandidatura(c.vaga, c.nome, c.cidade, id);
      const envios = await Promise.allSettled(destino.map((p) => avisarPessoa(p.email, aviso)));
      avisados = envios.filter((e) => e.status === "fulfilled" && e.value.enviados > 0).length;
    }
  } catch (e) { console.error("vagas: aviso falhou:", e instanceof Error ? e.message : "erro"); }

  // `elegiveis` só no modo de teste (token válido): quantos receberiam o aviso de verdade.
  return json(testePush ? { ok: true, avisados, elegiveis } : { ok: true, avisados });
}
