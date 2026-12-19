// Métricas por isca: qual post trouxe gente que COMPRA.
//
// A pergunta que isto responde não é "quantas respostas o story teve". É esta:
// a isca A teve 200 respostas e 10 vendas, a isca B teve 100 e 25 — a B é
// melhor, e é dela que se faz mais. Volume sem fechamento é vaidade.
//
// A ATRIBUIÇÃO tem quatro caminhos, e eles valem em ordem de confiança
// decrescente. Guardar COMO o lead foi atribuído é tão importante quanto a
// atribuição: um número que mistura "a Meta disse" com "o SDR achou" não serve
// para decidir onde gastar o próximo story.
//
//   1. `story`     — a resposta veio com `reply_to.story`, o id da story. É a
//                    Meta dizendo. Depende do toggle de mensagens na conta;
//   2. `ref`       — o link `ig.me/m/perfil?ref=<isca>` carimbou a origem;
//   3. `palavra`   — a primeira mensagem tinha a palavra-chave ("PDF");
//   4. `manual`    — o SDR escolheu no cadastro.
//
// Sem nenhum dos quatro, o lead fica SEM ISCA — e aparece assim, porque é o
// estado dos 9 leads que hoje têm o funil "Story de isca" sem saber qual.
import type { Deal, Message, Sale, State } from "./crm";

export type PlataformaDaIsca = "instagram-story" | "instagram-post" | "youtube" | "outro";

export const PLATAFORMAS: { id: PlataformaDaIsca; nome: string; grupo: "instagram" | "youtube" | "outro" }[] = [
  { id: "instagram-story", nome: "Story do Instagram", grupo: "instagram" },
  { id: "instagram-post", nome: "Post ou reels do Instagram", grupo: "instagram" },
  { id: "youtube", nome: "Vídeo do YouTube", grupo: "youtube" },
  { id: "outro", nome: "Outro", grupo: "outro" },
];

export type Isca = {
  id: string;
  project: string;
  plataforma: PlataformaDaIsca;
  titulo: string;
  /** Quando foi ao ar. */
  data: string;
  /** Link do post, ou o endereço de um print. Aparece como miniatura no cartão. */
  link: string;
  /** "PDF", "QUERO". Casada na primeira mensagem, sem acento e sem caixa. */
  palavraChave: string;
  /** O `ref` do link ig.me, quando houver. */
  ref: string;
  /** O id da story na Meta, quando a API estiver ligada. */
  storyId: string;
  ativa: boolean;
  criadaEm: string;
  /** Alcance e respostas que a Meta informou, quando houver insights. */
  insights?: { alcance?: number; respostas?: number; em: string };
};

/** Como o lead foi parar nesta isca. A ordem aqui é a de confiança. */
export type ComoAtribuido = "story" | "ref" | "palavra" | "manual";

export type AtribuicaoDaIsca = { iscaId: string; como: ComoAtribuido; em: string };

export const COMO_EXPLICA: Record<ComoAtribuido, string> = {
  story: "A Meta informou a story respondida",
  ref: "O link rastreável carimbou a origem",
  palavra: "A palavra-chave apareceu na primeira mensagem",
  manual: "Escolhida no cadastro do lead",
};

/** Sem acento, sem caixa, sem pontuação: é assim que a palavra-chave é casada. */
export const normalizar = (v: string) =>
  (v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").trim();

/**
 * A isca de um sinal recebido, pela ordem de confiança.
 *
 * Recebe tudo junto e decide uma vez: quem chama não precisa saber a ordem, e
 * a ordem não pode existir em dois lugares.
 */
export function atribuirIsca(opcoes: {
  iscas: Isca[];
  project: string;
  /** `message.reply_to.story.id` do webhook. */
  storyId?: string;
  /** `referral.ref` do webhook, ou da querystring do link. */
  ref?: string;
  /** O texto da primeira mensagem. */
  primeiraMensagem?: string;
}): { iscaId: string; como: ComoAtribuido } | null {
  const candidatas = opcoes.iscas.filter((i) => i.ativa && i.project === opcoes.project);

  if (opcoes.storyId) {
    const porStory = candidatas.find((i) => i.storyId && i.storyId === opcoes.storyId);
    if (porStory) return { iscaId: porStory.id, como: "story" };
  }
  if (opcoes.ref) {
    const alvo = normalizar(opcoes.ref);
    const porRef = candidatas.find((i) => i.ref && normalizar(i.ref) === alvo);
    if (porRef) return { iscaId: porRef.id, como: "ref" };
  }
  if (opcoes.primeiraMensagem) {
    /* A palavra-chave é casada por PALAVRA INTEIRA. "pdf" dentro de
       "pdfzinho" não conta, e sem isto uma isca com a palavra "oi" casaria
       com metade das conversas. */
    const palavras = new Set(normalizar(opcoes.primeiraMensagem).split(/\s+/));
    const porPalavra = candidatas.find((i) => i.palavraChave && palavras.has(normalizar(i.palavraChave)));
    if (porPalavra) return { iscaId: porPalavra.id, como: "palavra" };
  }
  return null;
}

export type NumerosDaIsca = {
  isca: Isca;
  /** Quantas pessoas responderam — hoje, quantos leads vieram dela. */
  responderam: number;
  leads: number;
  callsMarcadas: number;
  noShow: number;
  fecharam: number;
  faturamentoCents: number;
  /** De cada cem que responderam, quantas compraram. */
  taxaFechamento: number;
};

const ganhou = (d: Deal) => d.stage === "won";

/**
 * Os números de cada isca, mais a linha "sem identificação".
 *
 * A linha sem isca NÃO é descarte: são os leads que vieram de story e ninguém
 * soube de qual. Mostrá-la é o que faz alguém ir lá atribuir — escondê-la faria
 * a soma das iscas não bater com o total de leads, e aí ninguém confia em
 * número nenhum.
 */
export function numerosPorIsca(opcoes: {
  state: Pick<State, "deals" | "meetings" | "sales"> & { iscas?: Isca[]; funnels?: State["funnels"] };
  project?: string;
  de?: string;
  ate?: string;
}): { linhas: NumerosDaIsca[]; semIsca: Omit<NumerosDaIsca, "isca"> } {
  const { state } = opcoes;
  const iscas = (state.iscas ?? []).filter((i) => !opcoes.project || i.project === opcoes.project);
  const dentro = (iso: string) =>
    (!opcoes.de || iso >= opcoes.de) && (!opcoes.ate || iso <= `${opcoes.ate}T23:59:59.999Z`);

  const leads = (state.deals ?? [])
    .filter((d) => !d.deletedAt)
    .filter((d) => !opcoes.project || d.project === opcoes.project)
    .filter((d) => dentro(d.createdAt));

  const valorDe = (d: Deal) => {
    const venda = (state.sales ?? []).find((s: Sale) => s.dealId === d.id && s.status === "Ativa");
    return venda ? venda.amount : d.value || 0;
  };

  const montar = (doGrupo: Deal[], isca?: Isca): NumerosDaIsca | Omit<NumerosDaIsca, "isca"> => {
    const ids = new Set(doGrupo.map((d) => d.id));
    const calls = (state.meetings ?? []).filter((m) => ids.has(m.dealId));
    const ganhos = doGrupo.filter(ganhou);
    const responderam = doGrupo.length;
    const base = {
      responderam,
      leads: doGrupo.length,
      callsMarcadas: calls.length,
      noShow: calls.filter((m) => m.status === "No-show").length,
      fecharam: ganhos.length,
      faturamentoCents: ganhos.reduce((n, d) => n + valorDe(d), 0),
      taxaFechamento: responderam ? Math.round((ganhos.length / responderam) * 100) : 0,
    };
    return isca ? { isca, ...base } : base;
  };

  const linhas = iscas.map((isca) => montar(leads.filter((d) => d.isca?.iscaId === isca.id), isca) as NumerosDaIsca);
  const orfaos = leads.filter((d) => !d.isca?.iscaId && veioDeIsca(d, state));
  return { linhas, semIsca: montar(orfaos) };
}

/**
 * Este lead parece ter vindo de uma isca?
 *
 * Serve só para a linha "sem identificação", e é deliberadamente largo: funil
 * com "story", "isca" ou "youtube" no nome, ou origem Instagram. Errar para
 * mais aqui custa um lead a atribuir; errar para menos esconde o trabalho que
 * falta fazer.
 */
export function veioDeIsca(deal: Deal, state: { funnels?: { id: string; name: string }[] }): boolean {
  const funil = (state.funnels ?? []).find((f) => f.id === deal.funnelId)?.name ?? "";
  if (/story|isca|youtube|reels/i.test(funil)) return true;
  return deal.source === "Instagram";
}

/** O grupo de plataforma de uma isca, para os dois ícones da tela. */
export const grupoDa = (p: PlataformaDaIsca) => PLATAFORMAS.find((x) => x.id === p)?.grupo ?? "outro";

/** O resumo de um grupo: quantas iscas e quanto venderam. É o número do ícone. */
export function resumoDoGrupo(linhas: NumerosDaIsca[], grupo: "instagram" | "youtube" | "outro") {
  const minhas = linhas.filter((l) => grupoDa(l.isca.plataforma) === grupo);
  return {
    iscas: minhas.length,
    responderam: minhas.reduce((n, l) => n + l.responderam, 0),
    fecharam: minhas.reduce((n, l) => n + l.fecharam, 0),
    faturamentoCents: minhas.reduce((n, l) => n + l.faturamentoCents, 0),
  };
}
