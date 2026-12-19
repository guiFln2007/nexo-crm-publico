// Exportação de leads. Só o admin, e a regra mora aqui.
//
// Antes o CSV era montado no navegador a partir do estado já carregado, e a
// única barreira era uma flag no perfil — que o admin podia conceder a
// qualquer papel, e que não impedia nada do lado de cá. Agora o arquivo é
// gerado no servidor: quem não é admin recebe 403 e não existe caminho
// alternativo. O cliente manda só quais leads quer, para respeitar os filtros
// que ele aplicou na tela.
import { audit } from "@/lib/auth";
import { context, failure, json, verifyOrigin } from "@/lib/server";
import { contactOf, money, stageName } from "@/lib/crm";

export const dynamic = "force-dynamic";

/** `=`, `+`, `-` e `@` no começo viram fórmula no Excel. */
function celula(v: unknown) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const c = await context(request);
    if (!c.actor.isOwner) return json({ error: "Só o administrador exporta." }, 403);

    const body = (await request.json()) as { ids?: unknown };
    const pedidos = Array.isArray(body.ids) ? body.ids.map((v) => String(v)).slice(0, 20_000) : [];
    const escolhidos = new Set(pedidos);
    // Sem lista, exporta tudo que o admin enxerga.
    const leads = c.state.deals.filter((d) => !escolhidos.size || escolhidos.has(d.id));

    const linhas: unknown[][] = [
      ["Nome", "Empresa", "E-mail", "Telefone", "Canal", "Funil de origem", "Etapa", "Operação", "Valor (R$)"],
      ...leads.map((d) => {
        const contato = contactOf(c.state, d);
        return [
          contato.name, contato.company, contato.email, contato.phone, d.source,
          c.state.funnels.find((f) => f.id === d.funnelId)?.name ?? "",
          stageName(d.stage), d.project, money(d.value),
        ];
      }),
    ];

    // O log registra quantos e para qual operação. Nunca nome, e-mail ou telefone.
    await audit(c.auth, "export.leads", "deals", undefined, { linhas: leads.length });

    const csv = "﻿" + linhas.map((l) => l.map(celula).join(";")).join("\r\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return failure(e);
  }
}
