// Base de compradores: listar, ver compras, exportar CSV e mandar pro pipeline.
import { audit, userFromRequest } from "@/lib/auth";
import { compras, listar, resumo, toCsv, type Filtro } from "@/lib/compradores";
import { context, save } from "@/lib/server";
import { mutateState } from "@/lib/commands";
import type { Line } from "@/lib/integracoes/tipos";
import { db } from "@/lib/d1";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

async function requireUser(request: Request) {
  const user = await userFromRequest(request);
  if (!user) throw new Error("AUTH_REQUIRED");
  // O papel fino (SDR, Closer, Suporte/CS) mora no documento, e é ele que diz
  // quem abre a tela Compradores. O context carrega e aplica a regra.
  const ctx = await context(request);
  // Suporte/CS abre a tela para atender, mas o dinheiro é de quem tem
  // financeiro: os valores nem saem do banco para os outros.
  return { user, comValores: ctx.actor.isOwner || ctx.actor.finance };
}

function filtroDaUrl(url: URL): Filtro {
  const lista = (k: string) => (url.searchParams.get(k) || "").split(",").map((v) => v.trim()).filter(Boolean);
  return {
    busca: url.searchParams.get("busca") || undefined,
    linhas: lista("linhas") as Line[],
    plataformas: lista("plataformas"),
    de: url.searchParams.get("de") || undefined,
    ate: url.searchParams.get("ate") || undefined,
    comprou: (url.searchParams.get("comprou") || undefined) as Line | undefined,
    naoComprou: (url.searchParams.get("naoComprou") || undefined) as Line | undefined,
    status: (url.searchParams.get("status") || "todos") as Filtro["status"],
    ordenar: (url.searchParams.get("ordenar") || "ltv") as Filtro["ordenar"],
    pagina: Number(url.searchParams.get("pagina") || 1),
    porPagina: Number(url.searchParams.get("porPagina") || 50),
  };
}

export async function GET(request: Request) {
  try {
    const { user, comValores } = await requireUser(request);
    const url = new URL(request.url);

    const buyerId = url.searchParams.get("compras");
    if (buyerId) return json({ compras: await compras(buyerId, comValores) });

    if (url.searchParams.get("formato") === "csv") {
      // Exportação é só do admin e fica registrada.
      if (user.role !== "admin") return json({ error: "Só o administrador exporta a base." }, 403);
      const f = { ...filtroDaUrl(url), pagina: 1, porPagina: 200 };
      const todos: Record<string, unknown>[] = [];
      for (let p = 1; p <= 100; p++) {
        const lote = await listar({ ...f, pagina: p }, true);
        todos.push(...(lote.compradores as Record<string, unknown>[]));
        if (todos.length >= lote.total) break;
      }
      await audit(user, "export.compradores", "buyers", undefined, { linhas: todos.length, filtro: { ...f, busca: f.busca ? "(usado)" : null } });
      const csv = toCsv(todos, [
        { chave: "name", titulo: "Nome" }, { chave: "email", titulo: "E-mail" }, { chave: "phone", titulo: "Telefone" },
        { chave: "document", titulo: "Documento" }, { chave: "produtos", titulo: "Produtos" }, { chave: "linhas", titulo: "Linhas" },
        { chave: "plataformas", titulo: "Plataformas" }, { chave: "first_purchase_at", titulo: "Primeira compra" },
        { chave: "last_purchase_at", titulo: "Última compra" }, { chave: "purchase_count", titulo: "Compras" },
        { chave: "lifetime_cents", titulo: "LTV (centavos)" }, { chave: "status", titulo: "Status" },
        { chave: "first_utm_source", titulo: "Origem" }, { chave: "first_utm_campaign", titulo: "Campanha" },
      ]);
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="compradores-${new Date().toISOString().slice(0, 10)}.csv"`,
          "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const [lista, cabecalho] = await Promise.all([listar(filtroDaUrl(url), comValores), resumo(comValores)]);
    return json({ ...lista, resumo: cabecalho, comValores, podeExportar: user.role === "admin" });
  } catch (e) { return falha(e); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin) throw new Error("Origem da solicitação inválida.");
    const { user, comValores } = await requireUser(request);
    const body = (await request.json()) as { action?: string; buyerId?: string; project?: string };

    if (body.action === "mover-pipeline") {
      const buyer = await db().prepare("SELECT * FROM buyers WHERE id = ?").bind(String(body.buyerId))
        .first<{ id: string; name: string; email: string | null; phone: string | null; lifetime_cents: number; moved_to_pipeline_at: string | null; contact_id: string | null }>();
      if (!buyer) return json({ error: "Comprador não encontrado." }, 404);
      if (buyer.moved_to_pipeline_at && buyer.contact_id) return json({ error: "Este comprador já está no pipeline.", contactId: buyer.contact_id }, 409);

      const ctx = await context(request);
      const projeto = String(body.project || ctx.state.projects[0] || "Mentoria");
      const historico = await compras(buyer.id, comValores);
      // O histórico de compras vai como nota no card, para o closer ver na hora.
      const resumoCompras = historico
        .map((c) => `${c.product_name}${comValores ? ` · ${(Number(c.gross_cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : ""} · ${c.platform} · ${String(c.paid_at ?? c.created_at ?? "").slice(0, 10)}`)
        .join("\n");

      const antesContatos = new Set(ctx.state.contacts.map((c) => c.id));
      const antesDeals = new Set(ctx.state.deals.map((d) => d.id));
      const state = mutateState(ctx.state, {
        type: "lead.save",
        payload: {
          name: buyer.name || "Comprador", email: buyer.email || "", phone: buyer.phone || "",
          company: "", instagram: "", project: projeto, source: "Indicação", stage: "conversation",
          product: "Mentoria", value: 0, campaign: "Base de compradores",
          notes: `Veio da base de compradores.${comValores ? ` LTV ${(buyer.lifetime_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.` : ""}

Compras:
${resumoCompras}`,
          tags: ["Comprador"],
          // O comprador pode já existir como contato: aproveita em vez de barrar.
          reuseContact: true,
        },
      }, ctx.actor, ctx.demo);

      const salvo = await save(ctx, state);
      const novo = state.contacts.find((c) => !antesContatos.has(c.id))
        ?? state.contacts.find((c) => c.id === state.deals.find((d) => !antesDeals.has(d.id))?.contactId);
      await db().prepare("UPDATE buyers SET moved_to_pipeline_at = ?, contact_id = ?, updated_at = ? WHERE id = ?")
        .bind(new Date().toISOString(), novo?.id ?? null, new Date().toISOString(), buyer.id).run();
      await audit(user, "comprador.mover_pipeline", "buyer", buyer.id, { projeto });
      return json({ ok: true, contactId: novo?.id ?? null, revision: salvo.revision });
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (e) { return falha(e); }
}

function falha(e: unknown) {
  const m = e instanceof Error ? e.message : "Erro inesperado.";
  if (m === "AUTH_REQUIRED") return json({ error: "Entre para acessar seu CRM." }, 401);
  if (m === "TELA_NEGADA") return json({ error: "Esta tela não faz parte do seu acesso." }, 403);
  if (m === "CONFLICT") return json({ error: "Os dados foram atualizados em outra sessão. Atualize e tente novamente." }, 409);
  return json({ error: m }, 400);
}
