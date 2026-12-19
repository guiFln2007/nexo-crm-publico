// Importação e reconciliação, disparadas pelo painel. Só admin.
import { env } from "cloudflare:workers";
import { audit, userFromRequest } from "@/lib/auth";
import { pendingProducts } from "@/lib/integracoes/gravar";
import { importCakto, importTmb, reconcile, syncProducts } from "@/lib/integracoes/sincronizar";
import { gravarVinculos, montarPipelineMentoria } from "@/lib/integracoes/pipeline";
import { context, save } from "@/lib/server";
import { db } from "@/lib/d1";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

async function requireAdmin(request: Request) {
  const user = await userFromRequest(request);
  if (!user) throw new Error("AUTH_REQUIRED");
  if (user.role !== "admin") throw new Error("Só o administrador importa vendas.");
  return user;
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    const { results: runs } = await db().prepare(
      "SELECT platform, kind, started_at, finished_at, created, updated, skipped, error FROM sync_runs ORDER BY started_at DESC LIMIT 12",
    ).all();
    const { results: porLinha } = await db().prepare(
      `SELECT platform, line, status, COUNT(*) AS vendas,
              SUM(gross_cents) AS bruto, SUM(fee_cents) AS taxa,
              SUM(partner_cents) AS coprodutor, SUM(net_cents) AS liquido
       FROM sales GROUP BY platform, line, status ORDER BY platform, line, status`,
    ).all();
    const totais = await db().prepare(
      `SELECT (SELECT COUNT(*) FROM sales) AS vendas, (SELECT COUNT(*) FROM buyers) AS compradores,
              (SELECT COUNT(*) FROM products) AS produtos,
              (SELECT COUNT(*) FROM products WHERE line = 'A_CLASSIFICAR') AS a_classificar,
              (SELECT COUNT(*) FROM webhook_events WHERE signature_ok = 0) AS webhooks_recusados`,
    ).first();
    return json({ runs, porLinha, totais, pendentes: await pendingProducts() });
  } catch (e) { return falha(e); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin) throw new Error("Origem da solicitação inválida.");
    const admin = await requireAdmin(request);
    const body = (await request.json()) as { action?: string; operacao?: string };
    const { action } = body;

    if (action === "produtos") {
      const r = await syncProducts(admin.id);
      await audit(admin, "sync.produtos", undefined, undefined, r);
      return json(r);
    }
    if (action === "cakto") {
      const r = await importCakto(admin.id);
      await audit(admin, "sync.cakto", undefined, undefined, r);
      return json(r);
    }
    if (action === "tmb") {
      const r = await importTmb(admin.id);
      await audit(admin, "sync.tmb", undefined, undefined, r);
      return json(r);
    }
    // Vendas de mentoria viram oportunidade ganha no pipeline.
    if (action === "pipeline") {
      const r = await pipelineMentoria(request, admin.id);
      await audit(admin, "sync.pipeline", undefined, undefined, r);
      return json(r);
    }
    // Remove uma operação vazia (sobra do estado inicial). Só sai se nada
    // apontar para ela além dos funis padrão que nasceram junto.
    if (action === "limpar-operacao") {
      const nome = String((body as { operacao?: string }).operacao ?? "").trim();
      if (!nome) return json({ error: "Informe a operação." }, 400);
      const ctx = await context(request);
      const st = ctx.state;
      const presos = [
        ...st.deals.filter((d) => d.project === nome),
        ...st.contacts.filter((c) => c.project === nome),
        ...st.tasks.filter((t) => t.project === nome),
        ...st.fees.filter((f) => f.project === nome),
      ];
      if (presos.length) return json({ error: `A operação ${nome} ainda tem ${presos.length} registro(s). Nada foi removido.` }, 409);
      const funis = new Set(st.funnels.filter((f) => f.project === nome).map((f) => f.id));
      if (st.deals.some((d) => d.funnelId && funis.has(d.funnelId))) {
        return json({ error: "Há oportunidade amarrada a um funil desta operação." }, 409);
      }
      st.projects = st.projects.filter((p) => p !== nome);
      st.funnels = st.funnels.filter((f) => f.project !== nome);
      for (const m of st.members) if (Array.isArray(m.projects)) m.projects = m.projects.filter((p) => p !== nome);
      delete st.projectDetails[nome];
      await save(ctx, st);
      await audit(admin, "operacao.remover", "project", nome, { funisRemovidos: funis.size });
      return json({ ok: true, operacao: nome, funisRemovidos: funis.size, projetos: st.projects });
    }
    if (action === "reconciliar") {
      const r = await reconcile(admin.id);
      await audit(admin, "sync.reconciliar", undefined, undefined, r);
      return json(r);
    }
    // Catálogo + histórico das duas plataformas, na ordem certa.
    if (action === "tudo") {
      const produtos = await syncProducts(admin.id);
      const cakto = await importCakto(admin.id);
      let tmb: unknown = { pulado: "TMB_TOKEN ausente" };
      if ((env as unknown as Record<string, string | undefined>).TMB_TOKEN) tmb = await importTmb(admin.id);
      const pipeline = await pipelineMentoria(request, admin.id);
      const r = { produtos, cakto, tmb, pipeline };
      await audit(admin, "sync.tudo", undefined, undefined, r);
      return json(r);
    }
    return json({ error: "Ação desconhecida." }, 400);
  } catch (e) { return falha(e); }
}

/**
 * Monta os cards no documento do CRM. Usa a mesma gravação com comparação de
 * revisão do resto do app, então uma edição simultânea vira 409 em vez de
 * sobrescrever o trabalho de alguém.
 */
async function pipelineMentoria(request: Request, adminId: string) {
  const ctx = await context(request);
  const { state, resultado, vinculos } = await montarPipelineMentoria(ctx.state, adminId);
  // Grava também quando só houve remoção ou atualização de financeiro: sem
  // isso, tirar um produto do escopo apagava o card na memória e nunca no disco.
  const mudou = vinculos.length > 0 || resultado.removidos > 0 || resultado.financeiroAtualizado > 0 || resultado.desarquivados > 0;
  if (!mudou) return resultado;
  await save(ctx, state);
  if (vinculos.length) await gravarVinculos(vinculos);
  return resultado;
}

function falha(e: unknown) {
  const m = e instanceof Error ? e.message : "Erro inesperado.";
  if (m === "AUTH_REQUIRED") return json({ error: "Entre para acessar seu CRM." }, 401);
  return json({ error: m }, m.startsWith("Só o administrador") ? 403 : 400);
}
