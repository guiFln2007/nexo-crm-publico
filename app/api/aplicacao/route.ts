// A porta da página pública `/aplicacao` (Projeto 0 aos 100k).
//
// Sem login e sem token: a página é aberta, então quem chama é qualquer um.
// As travas, nesta ordem:
//   1. corpo de até 16 kB e `Origin` igual ao host do próprio CRM — a página
//      só é servida daqui, e navegador sempre manda `Origin` num POST;
//   2. campo isca (`site`, escondido da pessoa) e tempo mínimo na página:
//      robô que preenche tudo ou envia em menos de 4 s recebe "ok" e NÃO
//      grava nada — responder erro ensinaria o robô a contornar;
//   3. limite por IP: 5 envios por hora. O IP é guardado como hash, nunca cru.
// Depois disso, o mesmo caminho do `/api/formulario`: `gravarFormulario` e o
// push DEPOIS da gravação.
//
// MODO DE TESTE NO AR: com `x-nexo-form-token` válido, o cabeçalho
// `x-nexo-teste-push: <e-mail>` manda o aviso SÓ para essa pessoa (que tem de
// estar entre quem receberia). Sem isso, testar no publicado acordava todos os
// SDRs com um lead que ia ser apagado em seguida. Sem token, o cabeçalho é
// recusado — não é um jeito de o público calar o aviso.
import { env } from "cloudflare:workers";
import { db } from "@/lib/d1";
import {
  camposDaAplicacao, ETIQUETA_DA_APLICACAO, lerAplicacao, NOME_DO_FORMULARIO, ORIGEM_DA_APLICACAO,
} from "@/lib/aplicacao";
import { avisoDaAplicacao, mesmoToken, quemAvisarAplicacao } from "@/lib/formulario";
import { gravarFormulario } from "@/lib/formulario-gravar";
import { registrarResposta } from "@/lib/formularios-respostas";
import { avisarPessoa, pushConfigurado } from "@/lib/push";
import { normalizarHost } from "@/lib/host";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "no-store" } });

const LIMITE_POR_HORA = 5;
const TEMPO_MINIMO_MS = 4000;

async function hashDoIp(ip: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`aplicacao:${ip}`));
  return [...new Uint8Array(bytes)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** true = pode seguir. Conta o envio na mesma passada. */
async function dentroDoLimite(ip: string): Promise<boolean> {
  await db().prepare("CREATE TABLE IF NOT EXISTS aplicacao_envios (chave TEXT NOT NULL, em INTEGER NOT NULL)").run();
  await db().prepare("CREATE INDEX IF NOT EXISTS aplicacao_envios_chave ON aplicacao_envios (chave, em)").run();
  const chave = await hashDoIp(ip);
  const agora = Date.now();
  const linha = await db().prepare("SELECT COUNT(*) AS n FROM aplicacao_envios WHERE chave = ? AND em > ?")
    .bind(chave, agora - 3600_000).first<{ n: number }>();
  if ((linha?.n ?? 0) >= LIMITE_POR_HORA) return false;
  await db().batch([
    db().prepare("INSERT INTO aplicacao_envios (chave, em) VALUES (?, ?)").bind(chave, agora),
    db().prepare("DELETE FROM aplicacao_envios WHERE em < ?").bind(agora - 86400_000),
  ]);
  return true;
}

export async function POST(request: Request) {
  const texto = await request.text();
  if (texto.length > 16_000) return json({ error: "Envio grande demais." }, 413);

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

  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!(await dentroDoLimite(ip))) {
    return json({ error: "Muitos envios seguidos. Tente de novo em uma hora ou chame no Instagram." }, 429);
  }

  const lido = lerAplicacao(corpo);
  if (!lido.ok) return json({ error: lido.motivo }, 422);
  const a = lido.dados;

  const r = await gravarFormulario(a.entrada, {
    funil: ORIGEM_DA_APLICACAO,
    etiqueta: ETIQUETA_DA_APLICACAO,
    campos: camposDaAplicacao(a),
    historico: `score ${a.score}/100`,
  });
  if (!r.ok) return json({ error: r.erro }, r.status);
  const salvo = r.gravado;

  // ----- daqui para baixo nada pode derrubar a resposta: o lead já entrou -----
  // O envio em si, para a tela Formulários (a ficha guarda só o último).
  try {
    await registrarResposta({
      formulario: NOME_DO_FORMULARIO, operacao: salvo.operacao, dealId: salvo.dealId,
      nome: a.entrada.nome, email: a.entrada.email ?? null, telefone: a.entrada.telefone ?? null,
      instagram: a.entrada.instagram ?? null, score: a.score, respostas: a.respostas, utm: a.utm,
      origem: a.utm.utm_source || null,
    });
  } catch (e) { console.error("formulario_respostas:", e instanceof Error ? e.message : e); }

  let avisados = 0;
  if (pushConfigurado()) {
    const aviso = avisoDaAplicacao(a.entrada.nome, a.score, salvo.jaEra, salvo.dealId);
    const todos = quemAvisarAplicacao(salvo.state);
    const destino = testePush ? todos.filter((p) => p.email.trim().toLowerCase() === testePush) : todos;
    const envios = await Promise.allSettled(destino.map((p) => avisarPessoa(p.email, aviso)));
    avisados = envios.filter((e) => e.status === "fulfilled" && e.value.enviados > 0).length;
  }

  // O navegador recebe só o necessário: nada de id do lead nem score.
  return json({ ok: true, avisados });
}
