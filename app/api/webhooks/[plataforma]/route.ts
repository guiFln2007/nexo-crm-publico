// Recepção direta de webhook, quando a plataforma consegue falar com a máquina
// local. Em produção o caminho normal é o relay na Vercel — este endpoint
// continua valendo para teste local e para quem entregar direto.
//
// Assinatura inválida é recusada com 401 e registrada. A dedupe e o
// processamento são os mesmos do relay: moram em lib/integracoes/processar
// (venda) e lib/integracoes/meta (conversa).
import { env } from "cloudflare:workers";
import { db } from "@/lib/d1";
import * as cakto from "@/lib/integracoes/cakto";
import * as tmb from "@/lib/integracoes/tmb";
import { META_MAX_BODY, processarEventoMeta, verifyMetaSignature } from "@/lib/integracoes/meta";
import {
  concluirEvento, idDoEvento, nomeDoEvento, processarEvento, registrarEvento, sha256,
} from "@/lib/integracoes/processar";
import type { Platform } from "@/lib/integracoes/tipos";

export const dynamic = "force-dynamic";

const VENDAS: Platform[] = ["cakto", "tmb", "zuptos"];
const TODAS = [...VENDAS, "meta"];

const json = (d: unknown, s = 200) => Response.json(d, { status: s });
const vars = () => env as unknown as Record<string, string | undefined>;

/**
 * Verificação do webhook da Meta: ela chama uma vez com o verify token e espera
 * o challenge de volta em texto puro.
 */
export async function GET(request: Request, { params }: { params: Promise<{ plataforma: string }> }) {
  const { plataforma } = await params;
  if (plataforma === "meta") {
    const q = new URL(request.url).searchParams;
    const esperado = vars().META_VERIFY_TOKEN ?? "";
    const recebido = q.get("hub.verify_token") ?? "";
    const desafio = q.get("hub.challenge");
    const confere = !!esperado && recebido.length === esperado.length && recebido === esperado;
    if (q.get("hub.mode") === "subscribe" && confere && desafio) {
      return new Response(desafio, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return json({ error: "Verificação recusada." }, 403);
  }
  // Saúde do endpoint, sem revelar o que está configurado para quem não é da casa.
  const pendentes = await db().prepare(
    "SELECT COUNT(*) AS n FROM webhook_events WHERE processed_at IS NULL AND signature_ok = 1",
  ).first<{ n: number }>();
  return json({ ok: true, aguardando: pendentes?.n ?? 0 });
}

export async function POST(request: Request, { params }: { params: Promise<{ plataforma: string }> }) {
  const { plataforma } = await params;
  if (!TODAS.includes(plataforma)) return json({ error: "Plataforma desconhecida." }, 404);

  const limite = plataforma === "meta" ? META_MAX_BODY : 200_000;
  if (Number(request.headers.get("content-length") || 0) > limite) return json({ error: "Evento muito grande." }, 413);
  // O corpo tem de ser lido cru: reserializar invalida o HMAC.
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > limite) return json({ error: "Evento muito grande." }, 413);

  let raw: string;
  try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return json({ error: "Corpo não é UTF-8." }, 400); }

  let body: Record<string, unknown>;
  try { body = JSON.parse(raw) as Record<string, unknown>; }
  catch { return json({ error: "Corpo não é JSON." }, 400); }

  // --- Conversa pela Meta: Instagram e WhatsApp. Sem tabela de venda. ---
  if (plataforma === "meta") {
    const segredo = vars().META_APP_SECRET;
    if (!segredo) return json({ error: "META_APP_SECRET não configurado." }, 503);
    if (!await verifyMetaSignature(segredo, bytes, request.headers.get("x-hub-signature-256"))) {
      return json({ error: "Assinatura inválida." }, 401);
    }
    try {
      return json(await processarEventoMeta(body));
    } catch (e) {
      // 200 de propósito: a Meta reentrega em não-2xx e cada reentrega vira uma
      // nova tentativa do mesmo erro. O painel de Fontes mostra a falha.
      return json({ accepted: true, processed: false, error: e instanceof Error ? e.message : "falha ao processar" });
    }
  }

  const platform = plataforma as Platform;
  const bodyHash = await sha256(raw);

  // --- assinatura ---
  let ok = false;
  if (platform === "cakto") {
    const secret = vars().CAKTO_WEBHOOK_SECRET;
    if (!secret) return json({ error: "CAKTO_WEBHOOK_SECRET não configurado." }, 503);
    ok = await cakto.verifyWebhook(raw, request.headers.get("x-cakto-signature"), request.headers.get("x-cakto-timestamp"), secret);
  } else if (platform === "tmb") {
    if (!vars().TMB_WEBHOOK_TOKEN) return json({ error: "TMB_WEBHOOK_TOKEN não configurado." }, 503);
    ok = tmb.verifyWebhook(request);
  } else {
    const esperado = vars().ZUPTOS_WEBHOOK_TOKEN;
    if (!esperado) return json({ error: "ZUPTOS_WEBHOOK_TOKEN não configurado." }, 503);
    const recebido = request.headers.get("x-nexo-zuptos-token") || "";
    ok = recebido.length === esperado.length && recebido === esperado;
  }

  const evento = nomeDoEvento(platform, body);
  const eventoId = idDoEvento(platform, body, bodyHash);

  if (!ok) {
    await registrarEvento(platform, `rejeitado:${bodyHash.slice(0, 32)}`, evento, false, bodyHash);
    return json({ error: "Assinatura inválida." }, 401);
  }

  const { novo } = await registrarEvento(platform, eventoId, evento, true, bodyHash);
  if (!novo) return json({ accepted: true, duplicate: true });

  try {
    const r = await processarEvento(platform, evento, body);
    await concluirEvento(platform, eventoId);
    return json({ accepted: true, duplicate: false, ...r });
  } catch (e) {
    const erro = e instanceof Error ? e.message : "falha ao processar";
    await concluirEvento(platform, eventoId, erro);
    // 200 de propósito: a Cakto não reenvia em não-2xx, e o evento já está
    // registrado — a reconciliação diária conserta o que falhou aqui.
    return json({ accepted: true, processed: false, error: erro });
  }
}
