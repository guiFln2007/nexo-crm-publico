// Assinatura de aviso no aparelho.
//
// GET  devolve a chave pública VAPID, que o navegador precisa para assinar.
// POST guarda a assinatura do aparelho de quem está logado.
// DELETE apaga a assinatura (botão "não quero mais avisos" e troca de conta).
//
// A assinatura é ligada ao usuário da sessão: ninguém assina aviso de venda
// sem estar dentro do CRM.
import { env } from "cloudflare:workers";
import { userFromRequest } from "@/lib/auth";
import { apagarAssinatura, aparelhosComAviso, avisarPessoa, pushConfigurado, salvarAssinatura, type Assinatura } from "@/lib/push";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);

  /* A lista de quem ligou o aviso é do DONO: ela tem o e-mail e o aparelho de
     cada pessoa da equipe. O resto da rota continua aberto a quem está
     logado, porque assinar o próprio aparelho todo mundo pode. */
  if (new URL(request.url).searchParams.has("aparelhos")) {
    if (user.role !== "admin") return json({ error: "Somente o proprietário." }, 403);
    return json({ aparelhos: await aparelhosComAviso() });
  }

  const chave = (env as unknown as Record<string, string | undefined>).VAPID_PUBLIC_KEY;
  // Sem par VAPID o aparelho não tem o que assinar. A tela usa isto para
  // esconder o botão em vez de oferecer algo que vai falhar.
  if (!chave) return json({ configurado: false });
  return json({ configurado: true, chave });
}

function valida(a: unknown): a is Assinatura {
  const o = a as Assinatura | null;
  return !!o && typeof o.endpoint === "string" && /^https:\/\//.test(o.endpoint)
    && o.endpoint.length < 1000
    && !!o.keys && typeof o.keys.p256dh === "string" && typeof o.keys.auth === "string"
    && o.keys.p256dh.length < 200 && o.keys.auth.length < 100;
}

export async function POST(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  if (!pushConfigurado()) return json({ error: "Aviso no aparelho não configurado neste servidor." }, 503);

  let corpo: { assinatura?: unknown; testar?: boolean };
  try { corpo = (await request.json()) as typeof corpo; }
  catch { return json({ error: "Corpo não é JSON." }, 400); }

  if (!valida(corpo.assinatura)) return json({ error: "Assinatura inválida." }, 400);
  await salvarAssinatura(user.id, corpo.assinatura, request.headers.get("user-agent"));

  /* O teste sai na hora de assinar: é como a pessoa sabe que funcionou, e é o
     único jeito de descobrir que o aparelho recusa em silêncio.

     Vai para `avisarPessoa`, e não para `avisarTodos`. Era `avisarTodos`, o
     que significa que a equipe inteira recebia "Pronto, é assim que o aviso
     vai chegar" toda vez que uma pessoa ligasse o aviso no aparelho dela. Com
     ninguém assinado isso nunca apareceu; com a equipe ligando pelo convite do
     celular, seria uma notificação de teste por pessoa, para todo mundo. */
  if (corpo.testar) {
    const r = await avisarPessoa(user.email, {
      titulo: "AXO CRM", texto: "Pronto. É assim que o aviso de venda vai chegar.",
      url: "/", tag: "nexo-teste",
    });
    return json({ ok: true, teste: r });
  }
  return json({ ok: true });
}

export async function DELETE(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  let corpo: { endpoint?: string };
  try { corpo = (await request.json()) as typeof corpo; }
  catch { return json({ error: "Corpo não é JSON." }, 400); }
  if (!corpo.endpoint) return json({ error: "Endpoint ausente." }, 400);
  await apagarAssinatura(corpo.endpoint);
  return json({ ok: true });
}
