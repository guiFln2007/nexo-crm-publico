// Quem recebe o que numa venda, e o texto de cada um. SEM SERVIDOR.
//
// Separado de `comissao-aviso.ts` porque esta parte e PURA: ela nao fala com o
// D1 nem com o servico de push, e por isso pode ser usada em tres lugares que
// nao poderiam importar aquele arquivo —
//
//   - a rota `/api/vendas/recentes`, que monta o card do canto e nao pode
//     arrastar o modulo de push junto;
//   - `tests/comissao-aviso.test.ts`, que exercita a regra sem banco;
//   - `scripts/simular-aviso-comissao.mjs`, que roda em Node puro e mostra, com
//     o documento de producao, quem receberia o que na proxima venda.
//
// A conta em si nao mora aqui: ela vem de `repartirVenda`, em `comissao.ts`, a
// mesma funcao que a tela de Desempenho usa. O aviso no bolso e o painel nao
// podem discordar.
import { prepararDivisao, repartirVenda, type Fatia } from "./comissao";
import type { State } from "./crm";

const money = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export type VendaAvisada = {
  saleId: string;
  /** net + partner: o caixa da operação, que é a base da comissão. */
  operacaoCents: number;
  produto: string;
  dealId: string | null;
  /** A moeda em que a venda foi paga. Decide a bandeira do título. */
  moedaOriginal?: string | null;
};

/* A BANDEIRA DO PAÍS DA VENDA, e é a ÚNICA exceção à regra de não usar emoji
   (CLAUDE.md > Regras de interface). Ela foi pedida assim, e só vale para o
   título do aviso de venda — no push e no card que repete o mesmo texto.
   Em qualquer outro lugar do CRM continua valendo o ícone do lucide-react.

   Venda sem `original_currency` é venda em real: o banco guarda tudo
   convertido, e `original_currency` só é preenchido quando a venda NASCEU em
   outra moeda. */
const BANDEIRA: Record<string, string> = {
  BRL: "🇧🇷", USD: "🇺🇸", EUR: "🇪🇺", GBP: "🇬🇧",
};
export const bandeiraDa = (moeda?: string | null) =>
  BANDEIRA[String(moeda || "BRL").toUpperCase()] ?? BANDEIRA.BRL;

/** Uma pessoa, o que ela leva nesta venda e o aviso escrito para ela. */
export type AvisoDaPessoa = {
  email: string;
  nome: string;
  papel: string;
  centavos: number;
  titulo: string;
  texto: string;
};

/**
 * O texto de cada um.
 *
 * Três formatos, porque três situações diferentes:
 *
 * Desde 02/12 os três saem no mesmo desenho — título "Venda aprovada! |
 * <produto> <bandeira>" e UMA linha de corpo —, e o que muda é o que vem
 * depois do valor. Antes o título carregava o valor para uns e não para
 * outros, e dois avisos da mesma venda chegavam com cara de coisas
 * diferentes.
 *
 * - **o dono** vê o tamanho da venda e a parte dele. Ele é quem olha o caixa;
 * - **quem trabalhou a venda** (SDR, closer) vê só a COMISSÃO. O tamanho da
 *   venda não é informação que ele precisa no bolso, e mostrar o bruto ao lado
 *   do que ele leva é a conversa errada para chegar por notificação;
 * - **o sênior** vê como o dono, porque a parte dele é uma fatia da operação e
 *   não o pagamento de um papel.
 *
 * E quem não participou recebe o título e o VALOR da venda, sem comissão
 * nenhuma. O faturamento é informação de operação — o CRM já mostra o do dia
 * para a equipe inteira, de propósito, desde 20/11. Quanto o colega levou é
 * que não é informação de ninguém, e é isso que o teste cobra.
 */
export function textoDaComissao(
  papel: string,
  centavos: number,
  venda: { operacaoCents: number; produto: string; moedaOriginal?: string | null },
) {
  const produto = venda.produto || "Mentoria";
  const titulo = `Venda aprovada! | ${produto} ${bandeiraDa(venda.moedaOriginal)}`;
  const valor = money(venda.operacaoCents);

  /* UMA linha de corpo, nunca duas. Na bandeja do iPhone o aviso mostra duas
     linhas e corta o resto: com o valor numa e a comissão noutra, a segunda
     sumia atrás do "..." em aparelho com fonte grande. Tudo numa linha, com o
     separador do resto do CRM. */
  if (papel === "Dono" || papel === "Sênior") {
    return { titulo, texto: `${valor} · Sua parte: ${money(centavos)}` };
  }
  if (papel === "SDR" || papel === "Closer") {
    return { titulo, texto: `${valor} · Comissão: ${money(centavos)}` };
  }
  /* Quem não participou: o VALOR da venda, e nada de comissão. O faturamento
     do dia o CRM já mostra para a equipe inteira desde 20/11, de propósito;
     quanto o colega levou é que não é informação de ninguém. */
  return { titulo, texto: valor };
}

/** O papel de quem não entrou na repartição desta venda. */
export const SEM_FATIA = "—";

/**
 * Quem recebe o quê nesta venda. Função pura: o teste exercita isto, não o D1.
 *
 * `state` é o documento do CRM. A pessoa é achada pelo E-MAIL, e não pelo id,
 * porque o id do cadastro e o id da conta nem sempre são o mesmo — é o mesmo
 * motivo pelo qual `avisarPessoa` recebe e-mail (ver `lib/push.ts`).
 */
export function avisosDaVenda(state: State, venda: VendaAvisada): AvisoDaPessoa[] {
  const divisao = prepararDivisao(state);
  const card = venda.dealId
    ? (state.deals ?? []).find((d) => d.id === venda.dealId)
    : undefined;
  const { fatias } = repartirVenda(divisao, venda.operacaoCents, {
    sdrId: card?.sdrId, closerId: card?.closerId,
  });

  /* Duas fatias para a mesma pessoa viram uma. Acontece quando o dono também
     é sênior, ou quando a mesma pessoa é SDR e closer do card: ela recebe um
     aviso com a soma, não dois avisos com metades. */
  const porPessoa = new Map<string, Fatia>();
  for (const f of fatias) {
    const atual = porPessoa.get(f.pessoaId);
    if (atual) porPessoa.set(f.pessoaId, { ...atual, centavos: atual.centavos + f.centavos });
    else porPessoa.set(f.pessoaId, f);
  }

  const avisos: AvisoDaPessoa[] = [];
  const comFatia = new Set<string>();

  for (const [pessoaId, fatia] of porPessoa) {
    const membro = (state.members ?? []).find((m) => m.id === pessoaId);
    const email = (membro?.email ?? "").trim().toLowerCase();
    if (!email) continue; // sem e-mail não há conta, e sem conta não há aparelho
    comFatia.add(email);
    const { titulo, texto } = textoDaComissao(fatia.papel, fatia.centavos, venda);
    avisos.push({ email, nome: fatia.nome, papel: fatia.papel, centavos: fatia.centavos, titulo, texto });
  }

  // O resto da equipe: o aviso de que entrou venda, sem valor de ninguém.
  for (const m of state.members ?? []) {
    const email = (m.email ?? "").trim().toLowerCase();
    if (!email || !m.active || comFatia.has(email)) continue;
    const { titulo, texto } = textoDaComissao(SEM_FATIA, 0, venda);
    avisos.push({ email, nome: m.name, papel: SEM_FATIA, centavos: 0, titulo, texto });
  }

  return avisos;
}
