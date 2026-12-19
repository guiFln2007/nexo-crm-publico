// A folha da equipe. Só quem administra passa daqui.
//
// O gate não é escrito aqui: `lib/telas.ts` liga `/api/pagamentos` à tela
// `pagamentos`, que é `soAdmin`, e `context()` recusa antes de qualquer linha
// deste arquivo rodar (TELA_NEGADA → 403). A verificação explícita abaixo
// existe mesmo assim, porque esta é a rota que carrega salário e chave Pix:
// uma linha a mais custa nada e cobre o dia em que alguém mexer na tabela de
// rotas sem perceber o que estava protegendo.
import { context, json, verifyOrigin, save, failure } from "@/lib/server";
import { calcularComissoes } from "@/lib/comissao";
import { semArquivados } from "@/lib/reset";
import { db } from "@/lib/d1";
import { assert } from "@/lib/crm";
import {
  folhaVazia, mesDe, montarFolha, podeVerFolha, proximosPagamentos, resumoDaFolha,
  type Folha, type PessoaDaFolha,
} from "@/lib/pagamentos";

export const dynamic = "force-dynamic";

const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * O dinheiro que entrou no mês, por lead.
 *
 * É a MESMA consulta de `/api/desempenho` — mesma tabela, mesmos filtros, e
 * por isso os dois números batem. Venda arquivada fica de fora: ela saiu do
 * faturamento de propósito.
 */
async function vendasDoMes(mes: string) {
  const [ano, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const { results } = await db().prepare(
    `SELECT id, deal_id, net_cents, partner_cents, paid_at
       FROM sales
      WHERE deal_id IS NOT NULL AND deal_id <> ''
        AND archived_at IS NULL
        AND status = 'aprovada'
        AND paid_at IS NOT NULL AND paid_at >= ? AND paid_at <= ?`,
  ).bind(`${mes}-01T00:00:00.000Z`, `${mes}-${String(ultimo).padStart(2, "0")}T23:59:59.999Z`)
    .all<Record<string, unknown>>();

  return results
    .filter((r) => r.deal_id)
    .map((r, i) => ({
      saleId: String(r.id ?? `${r.deal_id}:${r.paid_at}:${i}`),
      dealId: String(r.deal_id),
      paidAt: String(r.paid_at),
      operacaoCents: Number(r.net_cents ?? 0) + Number(r.partner_cents ?? 0),
    }));
}

/** A comissão do mês, por pessoa, pela regra de `lib/comissao.ts`. */
async function comissaoDoMes(state: Parameters<typeof calcularComissoes>[0], mes: string) {
  const comissoes = calcularComissoes(semArquivados(state), await vendasDoMes(mes));
  const porMembro = new Map<string, number>();
  for (const p of comissoes.porPessoa ?? []) porMembro.set(p.pessoaId, p.comissaoCents);
  return porMembro;
}

const folhaDo = (state: { folha?: Folha }): Folha => state.folha ?? folhaVazia();

export async function GET(request: Request) {
  try {
    const c = await context(request);
    if (!podeVerFolha(c.actor)) return json({ error: "Esta tela não faz parte do seu acesso." }, 403);

    const url = new URL(request.url);
    const mes = MES_VALIDO.test(url.searchParams.get("mes") ?? "")
      ? url.searchParams.get("mes")!
      : mesDe(new Date().toISOString(), c.state.settings.timezone);

    const folha = folhaDo(c.state);
    const linhas = montarFolha({ folha, mes, comissaoPorMembro: await comissaoDoMes(c.state, mes) });
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: c.state.settings.timezone || "America/Sao_Paulo" })
      .format(new Date());

    /* O HISTÓRICO é a lista de meses que já têm pagamento marcado, do mais
       novo para o mais velho. Sai daqui pronto: a tela não deve varrer a
       folha inteira para descobrir onde clicar. */
    const meses = [...new Set(folha.pagos.map((p) => p.mes))].sort().reverse();

    return json({
      mes, hoje,
      linhas,
      resumo: resumoDaFolha(linhas),
      proximos: proximosPagamentos(linhas, hoje),
      meses,
      lembrete: { ligado: folha.lembreteLigado, destinatarios: folha.destinatarios },
      /* Para a aba oferecer o vínculo com quem já tem conta. Só nome e id:
         a tela não precisa do resto, e o que não sai não vaza. */
      equipe: c.state.members.filter((m) => m.active).map((m) => ({ id: m.id, nome: m.name })),
    });
  } catch (e) { return failure(e); }
}

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const c = await context(request);
    if (!podeVerFolha(c.actor)) return json({ error: "Esta tela não faz parte do seu acesso." }, 403);

    const body = (await request.json()) as Record<string, any>;
    const acao = String(body.acao ?? "");
    const folha = { ...folhaVazia(), ...folhaDo(c.state) };
    const agora = new Date().toISOString();
    const texto = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);

    if (acao === "pessoa.salvar") {
      const nome = texto(body.nome, 120);
      assert(nome.length >= 2, "Informe o nome de quem recebe.");
      const dia = Math.min(31, Math.max(1, Math.floor(Number(body.diaPagamento) || 1)));
      const salario = Math.max(0, Math.round(Number(body.salarioCents) || 0));
      /* O vínculo com a conta precisa ser de alguém que existe: id solto faria
         a comissão nunca aparecer, sem erro nenhum na tela. */
      const memberId = texto(body.memberId, 64);
      assert(!memberId || c.state.members.some((m) => m.id === memberId), "Essa pessoa não está na equipe.");

      const existente = folha.pessoas.find((p) => p.id === body.id);
      const pessoa: PessoaDaFolha = {
        id: existente?.id ?? crypto.randomUUID(),
        nome, funcao: texto(body.funcao, 60), memberId: memberId || undefined,
        salarioCents: salario, diaPagamento: dia,
        pix: texto(body.pix, 200), observacao: texto(body.observacao, 500),
        ativo: body.ativo !== false,
        criadoEm: existente?.criadoEm ?? agora,
      };
      folha.pessoas = existente
        ? folha.pessoas.map((p) => (p.id === pessoa.id ? pessoa : p))
        : [...folha.pessoas, pessoa];
    } else if (acao === "pessoa.remover") {
      /* Desativa, não apaga: o histórico de pagamento dela continua valendo, e
         sumir com a pessoa deixaria meses antigos com linha órfã. */
      folha.pessoas = folha.pessoas.map((p) => (p.id === body.id ? { ...p, ativo: false } : p));
    } else if (acao === "marcar.pago" || acao === "marcar.pendente") {
      const mes = String(body.mes ?? "");
      assert(MES_VALIDO.test(mes), "Mês inválido.");
      const pessoa = folha.pessoas.find((p) => p.id === body.pessoaId);
      assert(pessoa, "Pessoa não encontrada na folha.");
      folha.pagos = folha.pagos.filter((x) => !(x.pessoaId === pessoa!.id && x.mes === mes));
      if (acao === "marcar.pago") {
        /* O valor é CONGELADO no instante da marcação. A comissão de um mês
           aberto ainda sobe, e "já pago" não pode crescer sozinho depois de a
           transferência ter saído. */
        const comissaoCents = pessoa!.memberId
          ? (await comissaoDoMes(c.state, mes)).get(pessoa!.memberId) ?? 0 : 0;
        const salarioCents = Math.max(0, Math.round(pessoa!.salarioCents || 0));
        folha.pagos = [...folha.pagos, {
          pessoaId: pessoa!.id, mes, pagoEm: agora,
          porId: c.actor.id, porNome: c.actor.name,
          valorCents: salarioCents + comissaoCents, salarioCents, comissaoCents,
        }];
      }
    } else if (acao === "lembrete.salvar") {
      folha.lembreteLigado = body.ligado === true;
      folha.destinatarios = Array.isArray(body.destinatarios)
        ? [...new Set(body.destinatarios.map((e: unknown) => texto(e, 160).toLowerCase()).filter(Boolean))].slice(0, 10)
        : folha.destinatarios;
    } else {
      return json({ error: "Ação desconhecida." }, 400);
    }

    /* A folha é gravada direto no documento, sem passar por `mutateState`: ela
       não é comando do CRM e não entra no histórico do lead. O que ela deixa é
       a auditoria abaixo — e nela NUNCA vai valor nem Pix. */
    const state = { ...c.state, folha };
    const r = await save(c, state);
    const { audit } = await import("@/lib/auth");
    /* O `role` do log e o da CONTA (admin/member), e nao o papel do CRM: sao
       dois vocabularios, e misturar os dois ja confundiu quem leu o log. */
    await audit({ id: c.actor.id, email: c.auth.email, name: c.actor.name, role: c.auth.role, active: true },
      `folha.${acao}`, "folha", String(body.pessoaId ?? body.id ?? ""),
      /* Sem salário, sem Pix, sem total: o log diz O QUE foi feito e por quem,
         e quem lê o log não fica sabendo quanto alguém ganha. */
      { acao, mes: body.mes ?? null });
    return json({ ok: true, revision: r.revision });
  } catch (e) { return failure(e); }
}
