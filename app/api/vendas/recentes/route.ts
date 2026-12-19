// Vendas aprovadas que entraram depois de um instante. É o que o aviso do
// canto da tela consulta.
//
// Por que não vem no estado do CRM: venda mora em tabela, não no documento
// versionado, e carregar a lista inteira a cada busca automática para descobrir
// se entrou uma nova seria pagar leitura por nada. Aqui o filtro é por
// `paid_at`, que tem índice, com teto de 20 linhas.
//
// Quem é SDR ou closer também vê: venda nova é informação de operação, e o
// valor só aparece para quem tem permissão de dinheiro.
//
// **Esta rota não pode chamar `context()`.** Ele carrega o documento inteiro do
// CRM — meio megabyte — e faz `JSON.parse` mais `upgradeState` a cada chamada.
// Aqui isso rodaria a cada 30 segundos POR ABA ABERTA: com a equipe toda no
// CRM, é alguns megabytes por minuto lidos do D1 só para saber se entrou
// venda. Em 20/11 isso ajudou a derrubar o banco inteiro ("Your account is
// generating too much load on D1 DBs").
//
// Então a permissão vem do `users`, que é uma linha indexada: quem é admin vê
// o valor, o resto recebe o aviso sem o número. Mais restritivo do que a regra
// de `finance` do documento, e de propósito — dado financeiro erra para o lado
// de mostrar menos.
//
// ## A comissão de quem está olhando
//
// Desde 01/12 o card no canto diz a parte de quem o está vendo, e é O MESMO
// TEXTO do aviso que chega no celular. Ele NÃO é calculado aqui: quem reparte
// a venda é `lib/comissao-aviso.ts`, no instante em que ela entra, e deixa o
// resultado em `sale_commissions`. Aqui é só um JOIN por (venda, e-mail) —
// uma linha indexada, do tamanho certo para uma rota que roda de 30 em 30
// segundos por aba. Repartir aqui exigiria o documento do CRM, que é o que
// esta rota existe para não ler.
//
// Quem não tem linha na tabela não recebe número nenhum — nem o seu, nem o
// de ninguém. É o caso das vendas de antes desta mudança.
import { userFromRequest } from "@/lib/auth";
import { db } from "@/lib/d1";
import { nomeCurto } from "@/lib/crm";
import { textoDaComissao, SEM_FATIA } from "@/lib/comissao-texto";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

const HORAS = 3_600_000;

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);

  const url = new URL(request.url);
  const bruto = url.searchParams.get("desde") ?? "";
  // Sem instante válido, ou instante absurdo, a janela é a última hora: a
  // primeira abertura da tela não deve despejar aviso de venda de ontem.
  const pedido = Date.parse(bruto);
  const limite = Date.now() - 24 * HORAS;
  const desde = new Date(Number.isFinite(pedido) && pedido > limite ? pedido : Date.now() - HORAS).toISOString();

  /* Venda de teste não vira aviso. O prefixo `auditoria+` no e-mail do
     comprador é a marca que `scripts/contas-auditoria.mjs` usa em tudo o que
     cria, e o teste ponta a ponta registra uma venda de verdade para conferir
     se ela chega em Leads, Vendas e Desempenho. Ela chega — e, sem este
     filtro, chegava também como card no canto da tela de quem estivesse com o
     CRM aberto, com nome de comprador que não existe. */
  /* `LEFT JOIN` com o e-mail de quem pediu amarrado na condição: a consulta
     nunca vê a linha de outra pessoa, nem por engano de filtro depois. */
  const { results } = await db().prepare(
    `SELECT s.order_id, s.platform, s.product_name, s.line, s.gross_cents, s.currency,
            s.original_currency, s.original_gross_cents, s.paid_at,
            s.net_cents, s.partner_cents,
            b.name AS comprador,
            sc.papel AS meu_papel, sc.centavos AS minha_comissao
       FROM sales s
       LEFT JOIN buyers b ON b.id = s.buyer_id
       LEFT JOIN sale_commissions sc ON sc.sale_id = s.id AND sc.email = ?
      WHERE s.status = 'aprovada' AND s.archived_at IS NULL
        AND s.paid_at IS NOT NULL AND s.paid_at > ?
        AND (b.email IS NULL OR b.email NOT LIKE 'auditoria+%')
      ORDER BY s.paid_at DESC
      LIMIT 20`,
  ).bind(user.email.trim().toLowerCase(), desde).all<Record<string, unknown>>().catch(
    /* A tabela nasce no primeiro aviso de venda (`garantirTabelaComissoes`).
       Antes disso ela não existe, e um "no such table" aqui apagaria o card de
       venda da tela inteira — que é o que esta rota serve. Sem comissão, mas
       com o aviso. */
    async () => db().prepare(
      `SELECT s.order_id, s.platform, s.product_name, s.line, s.gross_cents, s.currency,
              s.original_currency, s.original_gross_cents, s.paid_at,
              s.net_cents, s.partner_cents,
              b.name AS comprador, NULL AS meu_papel, NULL AS minha_comissao
         FROM sales s
         LEFT JOIN buyers b ON b.id = s.buyer_id
        WHERE s.status = 'aprovada' AND s.archived_at IS NULL
          AND s.paid_at IS NOT NULL AND s.paid_at > ?
          AND (b.email IS NULL OR b.email NOT LIKE 'auditoria+%')
        ORDER BY s.paid_at DESC
        LIMIT 20`,
    ).bind(desde).all<Record<string, unknown>>(),
  );

  const dinheiro = user.role === "admin";
  return json({
    agora: new Date().toISOString(),
    vendas: results.map((r) => {
      const papel = (r.meu_papel as string | null) ?? null;
      const centavos = r.minha_comissao === null || r.minha_comissao === undefined
        ? null : Number(r.minha_comissao);
      /* O MESMO texto do push, pela mesma função. O card na tela e o aviso no
         bolso dizendo coisas diferentes sobre o mesmo dinheiro é exatamente o
         tipo de coisa que faz alguém parar de confiar nos dois. */
      const meu = papel !== null && centavos !== null
        ? textoDaComissao(papel, centavos, {
            operacaoCents: Number(r.net_cents ?? 0) + Number(r.partner_cents ?? 0),
            produto: String(r.product_name ?? ""),
            moedaOriginal: (r.original_currency as string | null) ?? null,
          })
        : null;
      return {
        orderId: String(r.order_id),
        plataforma: String(r.platform),
        produto: String(r.product_name ?? ""),
        operacao: String(r.line ?? ""),
        comprador: nomeCurto(String(r.comprador ?? "")),
        pagaEm: String(r.paid_at),
        // Valor é dado financeiro: quem não tem a permissão recebe o aviso sem
        // o número, e não um aviso mentindo zero.
        brutoCents: dinheiro ? Number(r.gross_cents ?? 0) : null,
        moedaOriginal: (r.original_currency as string | null) ?? null,
        brutoOriginalCents: dinheiro ? ((r.original_gross_cents as number | null) ?? null) : null,
        /* A parte de QUEM ESTÁ OLHANDO. `papel` vem como "—" para quem não
           participou da venda, e aí o texto sai sem número nenhum. */
        meuPapel: papel === SEM_FATIA ? null : papel,
        minhaComissaoCents: papel === SEM_FATIA ? null : centavos,
        meuTitulo: meu?.titulo ?? null,
        meuTexto: meu?.texto ?? null,
      };
    }),
  });
}
