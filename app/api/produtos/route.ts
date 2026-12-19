// Mapa produto → operação: qual produto da Cakto e da TMB pertence a qual
// operação, e quais entram na base de compradores.
//
// Antes isso só existia em lib/integracoes/classificacao.json, decidido no
// commit: produto novo entrava como A_CLASSIFICAR e ficava esperando alguém
// editar o arquivo e publicar. Agora a decisão é da tela, fica no banco e a
// importação respeita (ver classificadosNaMao em gravar.ts).
//
// O gate de tela já barra quem não é admin (telas.ts manda /api/produtos para
// "admin"); a checagem explícita na escrita é o cinto de segurança para o dia
// em que alguém mexer naquela tabela.
import { audit, userFromRequest } from "@/lib/auth";
import { context } from "@/lib/server";
import { ehAdmin } from "@/lib/telas";
import { classificarProduto, listarProdutos, BUYER_BASE_LINES, IMPORT_LINES } from "@/lib/integracoes/gravar";
import type { Line, Platform } from "@/lib/integracoes/tipos";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

/** As operações possíveis, na ordem em que fazem sentido na tela. */
const LINHAS: Line[] = ["MENTORIA", "LTA", "LTG", "RATO_ADS", "ADS_BORBA", "PERSONA_ADS_BORBA", "OUTROS", "A_CLASSIFICAR"];
const PLATAFORMAS: Platform[] = ["cakto", "tmb"];

export async function GET(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Faça login." }, 401);
    await context(request); // aplica a regra de tela
    return json({
      produtos: await listarProdutos(),
      linhas: LINHAS,
      // A tela precisa dizer a consequência de cada escolha, não só listar nomes.
      importadas: IMPORT_LINES,
      baseDeCompradores: BUYER_BASE_LINES,
    });
  } catch (e) {
    return erro(e);
  }
}

export async function POST(request: Request) {
  try {
    const user = await userFromRequest(request);
    if (!user) return json({ error: "Faça login." }, 401);
    const ctx = await context(request);
    if (!ehAdmin(ctx.actor)) return json({ error: "Só a administração classifica produto." }, 403);

    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const platform = String(body.platform ?? "") as Platform;
    const externalId = String(body.externalId ?? "").trim();
    const line = String(body.line ?? "") as Line;
    const inBuyerBase = body.inBuyerBase === true;

    if (!PLATAFORMAS.includes(platform)) return json({ error: "Plataforma inválida." }, 400);
    if (!externalId) return json({ error: "Produto não informado." }, 400);
    if (!LINHAS.includes(line)) return json({ error: "Operação inválida." }, 400);

    const r = await classificarProduto({ platform, externalId, line, inBuyerBase, por: user.email });
    if (!r.produto) return json({ error: "Produto não encontrado." }, 404);

    // O que mudou aqui muda relatório e base de compradores: fica registrado.
    await audit(user, `Produto ${platform}:${externalId} → ${line}${inBuyerBase ? " (base de compradores)" : ""}`);

    return json({
      ok: true,
      vendasAtualizadas: r.vendas,
      // Fora das linhas importadas, a próxima sincronização apaga as vendas
      // desse produto. Quem avisa é a tela, com este sinal.
      saiDoEscopo: !IMPORT_LINES.includes(line),
    });
  } catch (e) {
    return erro(e);
  }
}

function erro(e: unknown) {
  const m = e instanceof Error ? e.message : "falha";
  if (m === "AUTH_REQUIRED") return json({ error: "Faça login." }, 401);
  if (m === "TELA_NEGADA") return json({ error: "Sem acesso a esta tela." }, 403);
  return json({ error: m }, 500);
}
