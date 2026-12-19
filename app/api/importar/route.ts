// Importação por planilha. Dois passos: prévia (não grava nada) e confirmação.
import { audit, userFromRequest } from "@/lib/auth";
import { db } from "@/lib/d1";
import { CAMPOS, lerLinhas, parseCsv, sugerirMapeamento, type Mapeamento } from "@/lib/integracoes/csv";
import { finishRun, loadProducts, recomputeBuyers, startRun, upsertProduct, upsertSale } from "@/lib/integracoes/gravar";
import { lineForPlatform, type Platform } from "@/lib/integracoes/tipos";

export const dynamic = "force-dynamic";

const LIMITE = 5 * 1024 * 1024;   // 5 MB de planilha
const PLATAFORMAS: Platform[] = ["cakto", "tmb", "zuptos"];

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

async function requireAdmin(request: Request) {
  const user = await userFromRequest(request);
  if (!user) throw new Error("AUTH_REQUIRED");
  if (user.role !== "admin") throw new Error("Só o administrador importa planilha.");
  return user;
}

export async function GET() {
  return json({ campos: CAMPOS, plataformas: PLATAFORMAS });
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin) throw new Error("Origem da solicitação inválida.");
    const admin = await requireAdmin(request);

    const form = await request.formData();
    const acao = String(form.get("acao") ?? "previa");
    const platform = String(form.get("plataforma") ?? "") as Platform;
    if (!PLATAFORMAS.includes(platform)) return json({ error: "Plataforma inválida." }, 400);

    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File) || arquivo.size === 0) return json({ error: "Envie o arquivo CSV." }, 400);
    if (arquivo.size > LIMITE) return json({ error: "Planilha acima de 5 MB. Divida em partes." }, 413);

    const linhas = parseCsv(await arquivo.text());
    if (linhas.length < 2) return json({ error: "A planilha precisa de cabeçalho e ao menos uma linha." }, 400);

    const [cabecalho, ...corpo] = linhas;
    const mapaEnviado = form.get("mapeamento");
    const mapa: Mapeamento = mapaEnviado ? JSON.parse(String(mapaEnviado)) : sugerirMapeamento(cabecalho);

    const faltando = CAMPOS.filter((c) => c.obrigatorio && mapa[c.id] === undefined).map((c) => c.rotulo);
    if (faltando.length) {
      return json({ error: `Faltou apontar a coluna de: ${faltando.join(", ")}.`, cabecalho, mapa, campos: CAMPOS }, 400);
    }

    const lidas = lerLinhas(corpo, mapa, platform);
    const validas = lidas.filter((l) => l.sale);
    const erros = lidas.filter((l) => !l.sale);

    // --- prévia: devolve o que entenderia, sem tocar no banco ---
    if (acao !== "confirmar") {
      const porStatus: Record<string, number> = {};
      for (const l of validas) porStatus[l.sale!.status] = (porStatus[l.sale!.status] ?? 0) + 1;
      const produtos = [...new Set(validas.map((l) => l.sale!.productName))];
      const catalogo = await loadProducts();
      const conhecidos = produtos.filter((nome) =>
        [...catalogo.values()].some((p) => p.platform === platform) &&
        validas.some((l) => l.sale!.productName === nome && l.sale!.productExternalId && catalogo.has(`${platform}:${l.sale!.productExternalId}`)));

      return json({
        previa: true, cabecalho, mapa, campos: CAMPOS,
        totalLinhas: corpo.length, validas: validas.length, comErro: erros.length,
        erros: erros.slice(0, 20),
        porStatus, produtos: produtos.slice(0, 40), produtosConhecidos: conhecidos.length,
        // Mostra 5 linhas já interpretadas, com o comprador mascarado.
        amostra: validas.slice(0, 5).map((l) => ({
          pedido: l.sale!.orderId, produto: l.sale!.productName,
          bruto: l.sale!.grossCents / 100, status: l.sale!.status,
          pago_em: l.sale!.paidAt?.slice(0, 10) ?? null,
          comprador: mascarar(l.sale!.buyer.name), email: mascararEmail(l.sale!.buyer.email),
        })),
      });
    }

    // --- confirmação: grava ---
    const run = await startRun(platform, "csv", admin.id);
    let criados = 0, atualizados = 0, forasDeEscopo = 0;
    const tocados = new Set<string>();
    try {
      // Produto que só existe na planilha entra como A_CLASSIFICAR, nunca
      // importado às cegas: a venda dele fica de fora até você classificar.
      const novos = new Map<string, { nome: string; preco: number }>();
      for (const l of validas) {
        const id = l.sale!.productExternalId || `csv:${l.sale!.productName.toLowerCase().slice(0, 80)}`;
        l.sale!.productExternalId = id;
        if (!novos.has(id)) novos.set(id, { nome: l.sale!.productName, preco: l.sale!.grossCents });
      }
      const catalogo = await loadProducts();
      for (const [id, p] of novos) {
        if (catalogo.has(`${platform}:${id}`)) continue;
        await upsertProduct({ platform, externalId: id, name: p.nome, priceCents: p.preco, status: "csv", line: lineForPlatform(platform, p.nome) });
      }

      const atualizado = await loadProducts();
      for (const l of validas) {
        const res = await upsertSale(l.sale!, atualizado);
        if (!res.saved) { forasDeEscopo++; continue; }
        if (res.created) criados++; else atualizados++;
        if (res.buyerId) tocados.add(res.buyerId);
      }
      if (tocados.size) await recomputeBuyers([...tocados]);
      await finishRun(run, { created: criados, updated: atualizados, skipped: forasDeEscopo });
      await audit(admin, "importar.csv", "sales", platform, { criados, atualizados, forasDeEscopo, comErro: erros.length, arquivo: arquivo.name.slice(0, 80) });
      return json({ ok: true, criados, atualizados, forasDeEscopo, comErro: erros.length, erros: erros.slice(0, 20) });
    } catch (e) {
      await finishRun(run, { created: criados, updated: atualizados, skipped: forasDeEscopo, error: e instanceof Error ? e.message : "falhou" });
      throw e;
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : "Erro inesperado.";
    if (m === "AUTH_REQUIRED") return json({ error: "Entre para acessar seu CRM." }, 401);
    return json({ error: m }, m.startsWith("Só o administrador") ? 403 : 400);
  }
}

// A prévia não precisa expor dado pessoal inteiro na tela.
const mascarar = (v: string) => (v.length <= 3 ? v : `${v.slice(0, 3)}${"*".repeat(Math.min(v.length - 3, 8))}`);
const mascararEmail = (v: string | null) => {
  if (!v) return null;
  const [u, d] = v.split("@");
  return `${u.slice(0, 2)}***@${d}`;
};

export async function DELETE(request: Request) {
  // Desfaz a última importação por planilha de uma plataforma.
  try {
    const admin = await requireAdmin(request);
    const platform = new URL(request.url).searchParams.get("plataforma") as Platform;
    if (!PLATAFORMAS.includes(platform)) return json({ error: "Plataforma inválida." }, 400);
    const r = await db().prepare("DELETE FROM sales WHERE platform = ? AND source = 'csv'").bind(platform).run();
    await recomputeBuyers();
    await audit(admin, "importar.csv_desfeito", "sales", platform, { removidas: r.meta.changes });
    return json({ ok: true, removidas: r.meta.changes });
  } catch (e) {
    const m = e instanceof Error ? e.message : "Erro inesperado.";
    return json({ error: m }, m === "AUTH_REQUIRED" ? 401 : 400);
  }
}
