// O painel do e-mail: o que saiu, o que está esperando, e o botão de testar.
//
// Enquanto a chave do Resend não entra, "o e-mail não funciona" é uma frase
// sem conserto: não dá para saber se falta a chave, se o domínio não está
// verificado ou se o endereço está errado. Esta rota responde exatamente
// isso, com o último erro do Resend em português de quem errou.
//
// Só o dono e quem tem papel de Administrador: a lista de recentes mostra
// para quem o CRM escreveu.
import { userFromRequest } from "@/lib/auth";
import { context } from "@/lib/server";
import { audit } from "@/lib/auth";
import { drenarFila, enviar, estadoDoEmail, retomarDesistidas, temChave } from "@/lib/email";

export const dynamic = "force-dynamic";
const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  const c = await context(request);
  if (!c.actor.isOwner && c.actor.role !== "Administrador") return json({ error: "Área do proprietário." }, 403);
  return json(await estadoDoEmail());
}

export async function POST(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  const c = await context(request);
  if (!c.actor.isOwner && c.actor.role !== "Administrador") return json({ error: "Área do proprietário." }, 403);
  const origem = request.headers.get("origin");
  if (!origem || origem !== new URL(request.url).origin) return json({ error: "Origem da solicitação inválida." }, 400);

  let p: Record<string, unknown>;
  try { p = (await request.json()) as Record<string, unknown>; }
  catch { return json({ error: "Corpo não é JSON." }, 400); }
  const acao = String(p.acao || "");

  if (acao === "teste") {
    /* O teste vai para quem pediu, e não para um endereço digitado: e-mail de
       teste que sai para outra pessoa é o começo de um disparo não
       autorizado, e o que importa saber é se a entrega funciona. */
    const para = user.email;
    if (!para) return json({ error: "Sua conta não tem e-mail cadastrado." }, 400);
    if (!temChave()) {
      return json({
        ok: false,
        error: "A chave RESEND_API_KEY ainda não está nos segredos do worker. O teste entraria na fila sem sair.",
      }, 409);
    }
    const quando = new Date().toISOString();
    const r = await enviar({
      // O instante entra na chave: testar duas vezes manda dois e-mails, que
      // é o que a pessoa espera de um botão de teste.
      chave: `teste:${c.actor.id}:${quando}`,
      tipo: "teste",
      para,
      assunto: "Teste de envio do AXO CRM",
      html: `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:0;background:#f4f5f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border:1px solid #e4e6ea;border-radius:12px;padding:32px;font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e2430"><tr><td>
<p style="margin:0 0 6px;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#8a93a3">AXO CRM</p>
<h1 style="margin:0 0 18px;font-size:21px;font-weight:600;letter-spacing:-.3px">O envio está funcionando</h1>
<p style="margin:0 0 10px;color:#4a5365">Se esta mensagem chegou na caixa de entrada, os e-mails do CRM — convite de acesso, call marcada, remarcada, cancelada e o lembrete de 30 minutos — vão chegar pelo mesmo caminho.</p>
<p style="margin:0;padding-top:18px;border-top:1px solid #eef0f3;font-size:12px;color:#8a93a3">Pedido por ${c.actor.name} em ${quando.slice(0, 16).replace("T", " ")} UTC.</p>
</td></tr></table></td></tr></table></body></html>`,
      texto: `O envio está funcionando.\n\nSe esta mensagem chegou, os e-mails do CRM vão chegar pelo mesmo caminho.\n\nPedido por ${c.actor.name} em ${quando}.`,
    });
    await audit(user, "email.teste", "email", undefined, { estado: r.estado });
    if (r.estado === "enviado") return json({ ok: true, para, estado: r.estado, id: r.id });
    /* Endereço de auditoria (`@nexo.local` e parentes): o caminho funcionou
       inteiro e a mensagem foi registrada, mas ela NÃO foi entregue de
       propósito — domínio que não existe só geraria bounce. Isso é um
       resultado, e não um erro. */
    if (r.estado === "endereco-de-teste") {
      return json({
        ok: true, para, estado: r.estado,
        aviso: `${para} é um endereço de teste: a mensagem foi registrada, mas não foi entregue. Entre com uma conta de e-mail de verdade para receber.`,
      });
    }
    return json({
      ok: false,
      error: r.estado === "pendente"
        ? `O Resend recusou: ${r.motivo}. A mensagem ficou na fila e sai sozinha quando isso for resolvido.`
        : "Sua conta não tem e-mail cadastrado.",
    }, 409);
  }

  if (acao === "drenar") {
    const r = await drenarFila(25);
    await audit(user, "email.drenar", "email", undefined, r);
    return json({ ok: true, ...r });
  }

  if (acao === "retomar") {
    // Depois de consertar a causa (chave nova, domínio verificado), devolve
    // as desistências para a fila em vez de perdê-las.
    const r = await retomarDesistidas();
    const d = await drenarFila(25);
    await audit(user, "email.retomar", "email", undefined, { ...r, ...d });
    return json({ ok: true, ...r, ...d });
  }

  return json({ error: "Ação desconhecida." }, 400);
}
