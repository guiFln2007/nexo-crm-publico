// Pré-qualificação e lead score.
//
// Cinco perguntas fechadas que o SDR responde na própria conversa. Cada
// resposta vale uma fração do peso da pergunta, e a soma é o score de 0 a 100.
//
// Duas decisões que valem explicar:
//
//  - **Pergunta sem resposta não pontua.** Ela não é "zero ruim" nem é
//    descontada do total: simplesmente não soma. Por isso o lead meio
//    preenchido aparece como `incompleto` — o número já diz alguma coisa, mas
//    ainda não dá para comparar com um lead respondido inteiro.
//  - **Lead sem nenhuma resposta não tem score**, e não tem score é diferente
//    de ter score baixo. Os leads que já estavam no CRM antes disto existir
//    ficam sem selo até alguém sentar e preencher.
//
// Os pesos são editáveis em Administração e precisam somar 100, senão a escala
// deixaria de ir até 100 e o selo passaria a mentir.

export type Prequal = {
  caixa?: string; urgencia?: string; conhecimento?: string; experiencia?: string; borba?: string;
  notas?: string;
};
export type ChaveScore = "caixa" | "urgencia" | "conhecimento" | "experiencia" | "borba";
export type PesosScore = Record<ChaveScore, number>;

export const PESOS_PADRAO: PesosScore = { caixa: 30, urgencia: 20, conhecimento: 15, experiencia: 15, borba: 20 };

/**
 * `fator` é a forma da escala, não o peso: trocar o peso em Administração muda
 * quanto a pergunta vale, e a proporção entre as respostas continua a mesma.
 */
export const PERGUNTAS: { id: ChaveScore; titulo: string; opcoes: { valor: string; rotulo: string; fator: number }[] }[] = [
  {
    id: "caixa", titulo: "Caixa disponível",
    opcoes: [
      { valor: "1K", rotulo: "1K", fator: 0.2 },
      { valor: "2K", rotulo: "2K", fator: 0.4 },
      { valor: "3K", rotulo: "3K", fator: 0.6 },
      { valor: "4K", rotulo: "4K", fator: 0.8 },
      { valor: "5K+", rotulo: "5K+", fator: 1 },
    ],
  },
  {
    id: "urgencia", titulo: "Urgência",
    opcoes: [
      { valor: "baixa", rotulo: "Baixa", fator: 0.2 },
      { valor: "media", rotulo: "Média", fator: 0.6 },
      { valor: "alta", rotulo: "Alta", fator: 1 },
    ],
  },
  {
    id: "conhecimento", titulo: "Conhecimento do mercado",
    opcoes: [
      { valor: "baixo", rotulo: "Baixo", fator: 0.2 },
      { valor: "medio", rotulo: "Médio", fator: 0.6 },
      { valor: "alto", rotulo: "Alto", fator: 1 },
    ],
  },
  {
    id: "experiencia", titulo: "Experiência",
    opcoes: [
      { valor: "nunca", rotulo: "Nunca rodou", fator: 0.2 },
      { valor: "tentou", rotulo: "Já tentou", fator: 0.6 },
      { valor: "roda", rotulo: "Já roda", fator: 1 },
    ],
  },
  {
    // "Não conhece" vale zero de verdade, e não 20% como o degrau mais baixo
    // das outras: quem nunca ouviu falar não traz nenhuma confiança pronta.
    id: "borba", titulo: "Conhece o Borba",
    opcoes: [
      { valor: "nao", rotulo: "Não conhece", fator: 0 },
      { valor: "viu", rotulo: "Já viu algum vídeo", fator: 0.6 },
      { valor: "acompanha", rotulo: "Acompanha", fator: 1 },
    ],
  },
];

export const FAIXAS = [
  { ate: 20, nome: "Muito frio", cor: "#8f2b33", texto: "#ffd9dd" },
  { ate: 35, nome: "Frio", cor: "#d1495b", texto: "#2a0a0e" },
  { ate: 50, nome: "Morno", cor: "#e07a3f", texto: "#2a1206" },
  { ate: 65, nome: "Atenção", cor: "#e3b341", texto: "#2a2206" },
  { ate: 80, nome: "Bom", cor: "#4aa571", texto: "#062315" },
  { ate: 100, nome: "Quente", cor: "#3d7ddb", texto: "#f0f6ff" },
];

export const faixaDoScore = (score: number) => FAIXAS.find((f) => score <= f.ate) ?? FAIXAS[FAIXAS.length - 1];

export const pesosValidos = (p: PesosScore) =>
  PERGUNTAS.every((q) => Number.isFinite(p[q.id]) && p[q.id] >= 0) &&
  PERGUNTAS.reduce((v, q) => v + p[q.id], 0) === 100;

export function pesosDe(pesos?: Partial<PesosScore> | null): PesosScore {
  const completo = { ...PESOS_PADRAO, ...(pesos || {}) } as PesosScore;
  return pesosValidos(completo) ? completo : PESOS_PADRAO;
}

export type Score = { valor: number; respondidas: number; total: number; completo: boolean };

/**
 * O score do lead, ou `null` quando ele não respondeu nada.
 *
 * `null` é a resposta certa para "ainda não perguntamos": mostrar 0 colocaria
 * o lead não qualificado no mesmo lugar do lead ruim.
 */
export function calcularScore(prequal: Prequal | undefined, pesos?: Partial<PesosScore> | null): Score | null {
  if (!prequal) return null;
  const p = pesosDe(pesos);
  let valor = 0, respondidas = 0;
  for (const pergunta of PERGUNTAS) {
    const escolha = pergunta.opcoes.find((o) => o.valor === prequal[pergunta.id]);
    if (!escolha) continue;
    respondidas++;
    valor += p[pergunta.id] * escolha.fator;
  }
  if (!respondidas) return null;
  return { valor: Math.round(valor), respondidas, total: PERGUNTAS.length, completo: respondidas === PERGUNTAS.length };
}

/** Só o que é resposta válida entra no documento. */
export function limparPrequal(bruto: unknown): Prequal | undefined {
  if (!bruto || typeof bruto !== "object") return undefined;
  const entrada = bruto as Record<string, unknown>;
  const limpo: Prequal = {};
  for (const pergunta of PERGUNTAS) {
    const valor = entrada[pergunta.id];
    if (typeof valor === "string" && pergunta.opcoes.some((o) => o.valor === valor)) limpo[pergunta.id] = valor;
  }
  const notas = typeof entrada.notas === "string" ? entrada.notas.trim().slice(0, 2000) : "";
  if (notas) limpo.notas = notas;
  return Object.keys(limpo).length ? limpo : undefined;
}
