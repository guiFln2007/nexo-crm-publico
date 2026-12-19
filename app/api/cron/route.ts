// Disparo das rotinas de cron na máquina local.
//
// Em produção quem chama é a Cloudflare, pelo `scheduled` do Worker. Local não
// existe esse disparo: o wrangler oferece `/cdn-cgi/handler/scheduled`, mas com
// `assets` configurado — e a build do CRM configura — esse caminho não chega ao
// Worker e responde 500. Foi assim que o CRM passou 20h sem importar nada em
// 17/11, com venda e DM paradas no relay.
//
// Então o agendador chama esta rota. A lógica é a mesma de lib/integracoes/cron:
// aqui só entram o token e a escolha do cron.
import { env } from "cloudflare:workers";
import { rodarRotinaDeCron } from "@/lib/integracoes/cron";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

/** Comparação de tempo constante, para o token não vazar pelo relógio. */
function mesmoToken(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

export async function POST(request: Request) {
  const esperado = (env as unknown as Record<string, string | undefined>).CRON_TOKEN ?? "";
  if (!esperado) return json({ error: "CRON_TOKEN não configurado." }, 503);

  const recebido = (request.headers.get("x-nexo-cron-token") ?? "").trim();
  if (!mesmoToken(recebido, esperado)) return json({ error: "Token inválido." }, 401);

  const url = new URL(request.url);
  const cron = url.searchParams.get("cron") ?? "* * * * *";
  // `dias` é para conferir à mão quanto o CRM bate com a plataforma num período
  // maior. Teto de 90: acima disso a varredura passa do tempo do Worker.
  const dias = Math.min(90, Math.max(1, Number(url.searchParams.get("dias")) || 7));
  try {
    return json(await rodarRotinaDeCron(cron, dias));
  } catch (e) {
    // 500 de propósito: o agendador trata como falha e cai no plano B.
    return json({ error: e instanceof Error ? e.message : "falha na rotina" }, 500);
  }
}
