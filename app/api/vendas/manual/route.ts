// Venda registrada na mão, quando ela não foi rastreada por nenhuma plataforma
// (um Pix na conta, por exemplo).
//
// Entra na mesma tabela das vendas importadas, e por isso conta no faturamento
// do dia, em Compradores e nas métricas. O que a distingue é `source = manual`
// e a plataforma `manual` — para, no dia em que alguém perguntar "de onde veio
// esse número", a resposta estar na própria linha.
//
// Quem registra é o dono ou um closer: é dinheiro entrando, e lançamento de
// dinheiro não é de todo mundo.
import { userFromRequest, audit } from "@/lib/auth";
import { context, save } from "@/lib/server";
import { db } from "@/lib/d1";
import { funcaoDe } from "@/lib/crm";
import { resolveBuyer, recomputeBuyers } from "@/lib/integracoes/gravar";
import { talvezLiberarMentoriaManual } from "@/lib/integracoes/liberar-mentoria";
import { depois } from "@/lib/depois";
import { normalizeEmail, normalizePhone, cleanName } from "@/lib/integracoes/tipos";
import type { Line } from "@/lib/integracoes/tipos";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

/** Os dois produtos que se vende fora das plataformas, com a operação de cada. */
export const PRODUTOS_MANUAIS: { nome: string; line: Line }[] = [
  { nome: "Mentoria AdsBorba", line: "MENTORIA" },
  { nome: "Low Ticket Global", line: "LTG" },
];

/** O que a pessoa escolhe na tela, e para qual plataforma isso vai. */
const ESCOLHAS: Record<string, { platform: "tmb" | "cakto" | "manual"; metodo: string }> = {
  TMB: { platform: "tmb", metodo: "boleto" },
  Cakto: { platform: "cakto", metodo: "cartao" },
  Pix: { platform: "manual", metodo: "pix" },
  Outro: { platform: "manual", metodo: "outro" },
};

/** Venda parecida: mesma pessoa, valor perto e no mesmo punhado de dias. */
const PERTO = 0.05;
const DIAS = 7;

export async function POST(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);

  let c;
  try { c = await context(request); }
  catch { return json({ error: "Sessão inválida." }, 401); }

  const membro = c.state.members.find((m) => m.id === c.actor.id);
  const ehCloser = !!membro && funcaoDe(membro) === "Closer";
  if (!c.actor.isOwner && !ehCloser) return json({ error: "Só o dono e os closers registram venda na mão." }, 403);

  let p: Record<string, unknown>;
  try { p = (await request.json()) as Record<string, unknown>; }
  catch { return json({ error: "Corpo não é JSON." }, 400); }

  const nome = cleanName(p.nome);
  const email = normalizeEmail(p.email);
  const telefone = normalizePhone(p.telefone);
  if (!nome) return json({ error: "Informe o nome de quem comprou." }, 400);
  if (!email && !telefone) return json({ error: "Informe e-mail ou telefone: é por eles que a venda encontra o comprador." }, 400);

  const produto = PRODUTOS_MANUAIS.find((x) => x.nome === String(p.produto ?? ""));
  if (!produto) return json({ error: "Escolha o produto." }, 400);

  const escolha = ESCOLHAS[String(p.plataforma ?? "")];
  if (!escolha) return json({ error: "Escolha a plataforma." }, 400);

  const liquido = Math.round(Number(p.valorLiquidoCents ?? 0));
  if (!Number.isSafeInteger(liquido) || liquido <= 0) return json({ error: "Informe o valor líquido da venda." }, 400);

  const dia = String(p.data ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return json({ error: "Informe a data da venda." }, 400);
  // Meio-dia de Brasília: a data escolhida não escorrega de dia por fuso.
  const pagaEm = new Date(`${dia}T15:00:00.000Z`).toISOString();
  if (Date.parse(pagaEm) > Date.now() + 86_400_000) return json({ error: "A data da venda está no futuro." }, 400);

  const closerId = String(p.closerId ?? "");
  const closer = c.state.members.find((m) => m.id === closerId && m.active);
  if (!closer) return json({ error: "Escolha o closer da venda." }, 400);

  // --- venda parecida já registrada ----------------------------------------
  // Dois closers lançando o mesmo Pix é o erro que acontece de verdade. O
  // aviso não bloqueia: quem está vendo a tela decide, e manda `confirmado`.
  if (!p.confirmado) {
    const desde = new Date(Date.parse(pagaEm) - DIAS * 86_400_000).toISOString();
    const ate = new Date(Date.parse(pagaEm) + DIAS * 86_400_000).toISOString();
    const { results } = await db().prepare(
      `SELECT s.id, s.product_name, s.net_cents, s.gross_cents, s.paid_at, s.platform, b.name AS comprador
         FROM sales s JOIN buyers b ON b.id = s.buyer_id
        WHERE s.status = 'aprovada' AND s.paid_at BETWEEN ? AND ?
          AND ((? IS NOT NULL AND b.email = ?) OR (? IS NOT NULL AND b.phone = ?))`,
    ).bind(desde, ate, email, email, telefone, telefone).all<Record<string, unknown>>();

    const parecidas = results.filter((r) => {
      const n = Number(r.net_cents ?? 0) || Number(r.gross_cents ?? 0);
      return n > 0 && Math.abs(n - liquido) <= Math.max(liquido, n) * PERTO;
    });
    if (parecidas.length) {
      return json({
        duplicada: true,
        aviso: `Já existe venda parecida para esta pessoa: ${parecidas.map((r) => `${r.product_name} de ${(Number(r.net_cents || r.gross_cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em ${String(r.paid_at).slice(0, 10).split("-").reverse().join("/")}`).join("; ")}.`,
      }, 409);
    }
  }

  // --- grava ---------------------------------------------------------------
  const buyerId = await resolveBuyer({ name: nome, email, phone: telefone, document: null });
  const id = crypto.randomUUID();
  // O pedido carrega quem lançou e quando: é o que permite achar a linha
  // depois, e impede que dois cliques no mesmo botão virem duas vendas.
  const orderId = `manual-${dia}-${(email || telefone || nome).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24)}-${liquido}`;
  const agora = new Date().toISOString();
  const dealId = typeof p.dealId === "string" && c.state.deals.some((d) => d.id === p.dealId) ? p.dealId : null;

  const r = await db().prepare(
    `INSERT INTO sales (
       id,platform,order_id,product_external_id,product_name,line,buyer_id,
       gross_cents,discount_cents,fee_cents,partner_cents,net_cents,currency,payment_method,installments,
       status,raw_status,created_at,paid_at,financing_status,deal_id,source,synced_at
     ) VALUES (?,?,?,NULL,?,?,?,?,0,0,0,?,'BRL',?,1,'aprovada','manual',?,?,NULL,?,'manual',?)
     ON CONFLICT(platform,order_id) DO NOTHING`,
  ).bind(
    id, escolha.platform, orderId, produto.nome, produto.line, buyerId,
    liquido, liquido, escolha.metodo, pagaEm, pagaEm, dealId, agora,
  ).run();

  if ((r.meta.changes ?? 0) === 0) {
    return json({ error: "Esta venda já foi registrada (mesma pessoa, valor e dia)." }, 409);
  }
  if (buyerId) await recomputeBuyers([buyerId]);

  /* Acesso da mentoria. Esta rota não passa pelo `upsertSale` — ela grava
     direto, logo acima —, então o gatilho tem de estar aqui também. Sem isto,
     o comprador lançado na mão era o único que ficava esperando alguém
     cadastrar o acesso dele. Nunca derruba o lançamento da venda. */
  depois(`liberação manual ${orderId}`, () => talvezLiberarMentoriaManual({
    plataforma: escolha.platform, pedido: orderId, saleId: id, produto: produto.nome,
    line: produto.line, email: email || null, nome, telefone: telefone || null, pagaEm,
  }));

  /* A venda também entra no DOCUMENTO, quando ela tem lead.
     Sem isto, o card de WIN continuava com o selo "Venda a registrar" depois
     de a venda ter sido registrada: o selo olha `state.sales`, que só era
     preenchido pelo cron do pipeline — até quinze minutos depois, ou no dia
     seguinte. Quem acabou de lançar a venda via o CRM pedindo que ela fosse
     lançada. Aqui ela aparece no mesmo instante, no card, no Financeiro e na
     ficha do lead. */
  /* O documento usa revisão otimista: se outra aba salvar entre a leitura e a
     escrita, o `save` recusa. Isso acontece de verdade — a equipe inteira com
     o CRM aberto — e perder o vínculo por causa disso deixa o card pedindo
     uma venda que já existe. Três tentativas, cada uma relendo o documento. */
  let noDocumento = false;
  if (dealId) {
    for (let tentativa = 1; tentativa <= 3 && !noDocumento; tentativa += 1) {
      try {
        const ctx = tentativa === 1 ? c : await context(request);
        const estado = ctx.state;
        const card = estado.deals.find((d) => d.id === dealId);
        if (!card) break;
        if (estado.sales.some((v) => v.id === `sale-${id}`)) { noDocumento = true; break; }
        estado.sales.push({
          id: `sale-${id}`, dealId,
          gross: liquido, discount: 0, amount: liquido, installments: 1,
          method: escolha.metodo === "pix" ? "Pix" : escolha.metodo === "boleto" ? "Boleto" : "Cartão",
          platform: escolha.platform === "tmb" ? "TMB" : escolha.platform === "cakto" ? "Cakto" : "Manual",
          // Sem snapshot de taxa: o valor lançado aqui JÁ é o líquido.
          feeSnapshot: null, estimatedFee: 0, estimatedNet: liquido,
          due: dia, createdAt: pagaEm,
          receipts: [{ id: crypto.randomUUID(), gross: liquido, fee: 0, net: liquido, at: pagaEm, note: `Registrada na mão por ${ctx.actor.name}` }],
          status: "Ativa",
        });
        card.value = liquido;
        if (!card.product) card.product = produto.nome;
        card.updatedAt = agora;
        card.history.unshift({
          id: crypto.randomUUID(), at: agora, actor: ctx.actor.name,
          text: `Venda de ${(liquido / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} registrada na mão (${produto.nome}).`,
        });
        await save(ctx, estado);
        noDocumento = true;
      } catch {
        /* Esgotadas as tentativas, a venda JÁ está gravada no banco e o cron do
           pipeline a vincula depois. Não é motivo para dizer que falhou. */
      }
    }
  }

  await audit(c.auth, "sale.manual", "sales", id, {
    produto: produto.nome, liquido, plataforma: escolha.platform, closer: closer.name, dia,
  });

  return json({ ok: true, id, orderId, noDocumento });
}
