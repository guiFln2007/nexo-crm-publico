// Responder uma DM pelo CRM.
//
// Fluxo: confere a janela de 24h → manda pela Graph → só então grava a mensagem
// na conversa. Nessa ordem de propósito: mensagem gravada que não saiu é pior
// do que mensagem não gravada, porque quem lê a tela acha que já respondeu.
//
// GET devolve o estado da janela, para a tela avisar antes de alguém escrever.
import { userFromRequest } from "@/lib/auth";
import { context, save } from "@/lib/server";
import { mutateState } from "@/lib/commands";
import { podeEditarLead } from "@/lib/crm";
import { contasInstagram } from "@/lib/integracoes/meta";
import { credencial, enviarDm, janela, JANELA_HORAS } from "@/lib/integracoes/instagram-api";
import { env } from "cloudflare:workers";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Última mensagem que o cliente mandou neste lead. É ela que abre a janela. */
function ultimaEntrada(messages: { dealId: string; direction: string; at: string }[], dealId: string) {
  let maior: string | null = null;
  for (const m of messages) {
    if (m.dealId !== dealId || m.direction !== "in") continue;
    if (!maior || m.at > maior) maior = m.at;
  }
  return maior;
}

/** O texto que a tela mostra, já mastigado. */
function aviso(j: ReturnType<typeof janela>) {
  if (j.aberta) {
    const h = Math.floor(j.minutosRestantes / 60), m = j.minutosRestantes % 60;
    return `Pode responder até ${hora(j.fecha)} (${h ? `${h}h ${m}min` : `${m} min`} restantes).`;
  }
  return j.motivo === "passou de 24h"
    ? `Janela fechada: passaram mais de ${JANELA_HORAS}h desde a última mensagem do cliente. Só dá para continuar quando ele escrever de novo.`
    : "Janela fechada: este contato ainda não mandou nenhuma mensagem.";
}

export async function GET(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Faça login." }, 401);
    const ctx = await context(request);
    const dealId = new URL(request.url).searchParams.get("dealId") ?? "";
    const d = ctx.state.deals.find((x) => x.id === dealId);
    if (!d || !podeEditarLead(d, ctx.actor)) return json({ error: "Lead não encontrado." }, 404);

    const j = janela(ultimaEntrada(ctx.state.messages, dealId));
    const cred = await credencial();
    return json({
      janela: j, aviso: aviso(j),
      pronta: cred.ok,
      falta: cred.ok ? null : cred.motivo,
    });
  } catch (e) { return erro(e); }
}

export async function POST(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Faça login." }, 401);
    const ctx = await context(request);

    const body = await request.json().catch(() => ({})) as { dealId?: string; texto?: string };
    const dealId = String(body.dealId ?? "");
    const texto = String(body.texto ?? "").trim();
    const d = ctx.state.deals.find((x) => x.id === dealId);
    if (!d || !podeEditarLead(d, ctx.actor)) return json({ error: "Lead não encontrado." }, 404);
    if (d.source !== "Instagram") return json({ error: "Esta conversa não é do Instagram." }, 400);
    if (texto.length < 1) return json({ error: "Escreva a mensagem." }, 400);

    const j = janela(ultimaEntrada(ctx.state.messages, dealId));
    if (!j.aberta) return json({ error: aviso(j), janela: j }, 409);

    const contato = ctx.state.contacts.find((c) => c.id === d.contactId);
    const externo = contato?.externalIds?.Instagram ?? "";
    const [conta, igsid] = externo.includes(":") ? externo.split(":") : ["", externo];
    if (!igsid) return json({ error: "Este contato não tem id do Instagram." }, 400);

    // A conta que responde é a mesma que recebeu; quando o id não veio junto,
    // vale a primeira conta configurada.
    const contas = contasInstagram((env as unknown as Record<string, string | undefined>).INSTAGRAM_ACCOUNTS_JSON);
    const de = conta || contas[0]?.accountId;
    if (!de) return json({ error: "Nenhuma conta do Instagram configurada." }, 400);

    const envio = await enviarDm(de, igsid, texto);
    if (!envio.enviado) return json({ error: envio.erro }, 502);

    // Saiu de verdade: agora pode entrar na conversa.
    const state = mutateState(ctx.state, { type: "message.send", payload: { dealId, text: texto, entregue: true } }, ctx.actor, ctx.demo);
    const salvo = await save(ctx, state);
    return json({ ok: true, janela: j, aviso: aviso(j), estado: salvo });
  } catch (e) { return erro(e); }
}

function erro(e: unknown) {
  const m = e instanceof Error ? e.message : "falha";
  if (m === "AUTH_REQUIRED") return json({ error: "Faça login." }, 401);
  if (m === "TELA_NEGADA") return json({ error: "Sem acesso a esta tela." }, 403);
  return json({ error: m }, 500);
}
