// Formulário de aplicação do Projeto 0 aos 100k, servido pelo próprio CRM.
//
// Era uma página no Netlify que gravava num Supabase à parte, com um painel
// próprio para ler as respostas. Agora a página mora em `/aplicacao`, e cada
// envio vira lead direto no pipeline — o CRM é o painel.
//
// As perguntas, os pesos e a conta do score moram AQUI, no servidor. A página
// recebe só os textos (sem os pontos) e manda de volta o ÍNDICE de cada
// opção; quem calcula é o servidor. Score calculado no navegador é número que
// qualquer um escreve no console.
//
// A conta é a mesma da página antiga, ao centavo: escolha simples vale
// `pts × w`; a de múltipla escolha vale o MAIOR `pts` marcado × `w`; a
// resposta livre não pontua; o score é `round(soma / máximo × 100)`.
import type { EntradaDeFormulario } from "./formulario";

export const NOME_DO_FORMULARIO = "Projeto 0 aos 100k";
export const OPERACAO_DA_APLICACAO = "Mentoria AdsBorba";
/** A origem de funil (lista de `templates` em lib/operations.ts). */
export const ORIGEM_DA_APLICACAO = "Projeto 0 aos 100k";
export const ETIQUETA_DA_APLICACAO = "Aplicação 0 aos 100k";
export const CAMPO_SCORE = "Score 0 aos 100k";
/** Quando a página `/aplicacao` foi ao ar (meia-noite de Brasília). */
export const CRIADO_EM_DA_APLICACAO = "2026-12-19T03:00:00.000Z";

type Opcao = { t: string; pts: number };
export type Pergunta =
  | { id: string; type: "choice"; w: number; rotulo: string; title: string; hint?: string; options: Opcao[] }
  | { id: string; type: "multi"; w: number; max: number; rotulo: string; title: string; hint?: string; options: Opcao[] }
  | { id: string; type: "text"; rotulo: string; title: string; hint?: string; placeholder?: string; min: number }
  | { id: string; type: "contact"; title: string; hint?: string; destaque?: string };

export const PERGUNTAS_APLICACAO: Pergunta[] = [
  { id: "objetivo", type: "choice", w: 1, rotulo: "Objetivo em 6 meses",
    title: "Entrando no projeto, como você se vê daqui a 6 meses?",
    options: [
      { t: "Fazendo minhas primeiras vendas no digital", pts: 1 },
      { t: "Tendo uma renda extra consistente todo mês", pts: 2 },
      { t: "Substituindo minha renda atual e vivendo do digital", pts: 3 },
      { t: "Escalando múltiplas operações, mantendo um lucro constante todos os dias", pts: 3 },
    ] },
  { id: "momento", type: "choice", w: 1, rotulo: "Momento no digital",
    title: "Em que momento você está hoje no digital?",
    options: [
      { t: "Nunca vendi nada online", pts: 1 },
      { t: "Já tentei, mas não tive resultado", pts: 2 },
      { t: "Já vendo, mas sem constância", pts: 3 },
      { t: "Vendo todo mês e quero escalar", pts: 4 },
    ] },
  { id: "faturamento", type: "choice", w: 2, rotulo: "Faturamento mensal",
    title: "Quanto você fatura por mês hoje, somando todas as fontes?",
    options: [
      { t: "Até R$ 2 mil", pts: 1 },
      { t: "De R$ 2 mil a R$ 5 mil", pts: 2 },
      { t: "De R$ 5 mil a R$ 10 mil", pts: 3 },
      { t: "Acima de R$ 10 mil", pts: 4 },
    ] },
  { id: "trafego", type: "choice", w: 2, rotulo: "Tráfego pago",
    title: "Você já investiu em tráfego pago?",
    options: [
      { t: "Nunca investi", pts: 1 },
      { t: "Já testei pouco, sem método", pts: 2 },
      { t: "Invisto com frequência", pts: 3 },
      { t: "Invisto mais de R$ 3 mil por mês", pts: 4 },
    ] },
  { id: "trava", type: "multi", w: 2, max: 3, rotulo: "O que trava",
    title: "Hoje, o que mais te impede de ter vendas todos os dias no digital?",
    hint: "Marque até 3 opções.",
    options: [
      { t: "Não sei por onde começar e fico perdido com tanta informação", pts: 1 },
      { t: "Tenho medo de colocar dinheiro em anúncio e perder", pts: 1 },
      { t: "Já anunciei, mas não vende, ou vende um dia e depois morre", pts: 4 },
      { t: "Já vendo, mas quero mais estrutura e previsibilidade para escalar", pts: 4 },
    ] },
  { id: "tempo", type: "choice", w: 1, rotulo: "Horas por dia",
    title: "Quantas horas por dia você consegue dedicar ao projeto?",
    options: [
      { t: "Menos de 1 hora", pts: 0 },
      { t: "De 1 a 2 horas", pts: 2 },
      { t: "De 2 a 4 horas", pts: 3 },
      { t: "Mais de 4 horas", pts: 4 },
    ] },
  { id: "porque_agora", type: "text", rotulo: "Por que agora",
    title: "Por que isso é prioridade para você agora, e por que deveríamos te escolher?",
    hint: "Seja objetivo. Essa resposta é decisiva na análise da sua aplicação.",
    placeholder: "Em poucas linhas: o que está acontecendo hoje e por que agora é o momento.",
    min: 20 },
  { id: "investimento", type: "choice", w: 3, rotulo: "Investimento",
    title: "Se for aprovado, quanto você consegue investir no seu crescimento?",
    hint: "Considerando o projeto e o tráfego. Seja realista: essa resposta é qualificatória.",
    options: [
      { t: "Não tenho como investir agora", pts: 0 },
      { t: "Até R$ 2 mil", pts: 1 },
      { t: "De R$ 2 mil a R$ 5 mil", pts: 3 },
      { t: "De R$ 5 mil a R$ 10 mil", pts: 4 },
      { t: "Acima de R$ 10 mil", pts: 5 },
    ] },
  { id: "inicio", type: "choice", w: 1.5, rotulo: "Início",
    title: "Se for aprovado, em quanto tempo você consegue começar?",
    options: [
      { t: "Imediatamente", pts: 4 },
      { t: "Nos próximos 15 dias", pts: 3 },
      { t: "Nos próximos 30 dias", pts: 2 },
      { t: "Daqui a alguns meses", pts: 0 },
    ] },
  { id: "contato", type: "contact",
    title: "Última etapa: para onde enviamos o resultado da sua análise?",
    hint: "Se você for aprovado, eu mesmo vou te chamar.",
    destaque: "Ao enviar, você desbloqueia e libera o vídeo de um mentorado que fez do 0 aos 100K." },
];

/** O que a página recebe: os textos, sem os pontos nem os pesos. */
export function perguntasPublicas() {
  return PERGUNTAS_APLICACAO.map((q) => {
    if (q.type === "choice" || q.type === "multi") {
      const { w: _w, rotulo: _r, options, ...resto } = q as Extract<Pergunta, { type: "choice" | "multi" }>;
      return { ...resto, options: options.map((o) => ({ t: o.t })) };
    }
    if (q.type === "text") { const { rotulo: _r, ...resto } = q; return resto; }
    return q;
  });
}

const CHAVES_UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref"] as const;
const limpo = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export type Aplicacao = {
  entrada: EntradaDeFormulario;
  score: number;
  /** Rótulo curto → resposta, na ordem das perguntas. Vai para os campos da ficha. */
  respostas: [string, string][];
  utm: Record<string, string>;
};

/** Score 0–100 a partir dos índices escolhidos. Exportado para o teste. */
export function calcularScoreAplicacao(escolhas: Record<string, number | number[]>): number {
  let soma = 0, maximo = 0;
  for (const q of PERGUNTAS_APLICACAO) {
    if (q.type !== "choice" && q.type !== "multi") continue;
    const e = escolhas[q.id];
    const marcadas = (Array.isArray(e) ? e : typeof e === "number" ? [e] : []).filter((i) => q.options[i]);
    const pts = marcadas.length ? Math.max(...marcadas.map((i) => q.options[i].pts)) : 0;
    soma += pts * q.w;
    maximo += Math.max(...q.options.map((o) => o.pts)) * q.w;
  }
  return Math.round((soma / maximo) * 100);
}

/**
 * Valida o envio inteiro e devolve o que o CRM grava. Recusa o que a página
 * de verdade nunca mandaria: opção fora da lista, pergunta pulada, contato
 * incompleto. As mesmas regras que a página confere na tela.
 */
export function lerAplicacao(corpo: unknown): { ok: true; dados: Aplicacao } | { ok: false; motivo: string } {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const r = (c.respostas ?? {}) as Record<string, unknown>;
  const k = (c.contato ?? {}) as Record<string, unknown>;

  const escolhas: Record<string, number | number[]> = {};
  const respostas: [string, string][] = [];
  for (const q of PERGUNTAS_APLICACAO) {
    if (q.type === "contact") continue;
    const v = r[q.id];
    if (q.type === "choice") {
      if (typeof v !== "number" || !Number.isInteger(v) || !q.options[v]) return { ok: false, motivo: `Responda: ${q.title}` };
      escolhas[q.id] = v;
      respostas.push([q.rotulo, q.options[v].t]);
    } else if (q.type === "multi") {
      const lista = Array.isArray(v) ? [...new Set(v)] : [];
      if (!lista.length || lista.length > q.max || lista.some((i) => typeof i !== "number" || !Number.isInteger(i) || !q.options[i])) {
        return { ok: false, motivo: `Responda: ${q.title}` };
      }
      const ix = (lista as number[]).sort((a, b) => a - b);
      escolhas[q.id] = ix;
      respostas.push([q.rotulo, ix.map((i) => q.options[i].t).join(" | ")]);
    } else {
      const texto = limpo(v, 3000);
      if (texto.length < q.min) return { ok: false, motivo: "Escreva pelo menos uma frase completa." };
      respostas.push([q.rotulo, texto]);
    }
  }

  const nome = limpo(k.nome, 120).replace(/\s+/g, " ");
  if (nome.split(" ").length < 2) return { ok: false, motivo: "Coloca nome e sobrenome." };
  const telefone = limpo(k.whatsapp, 40).replace(/\D/g, "");
  if (telefone.length < 10 || telefone.length > 13) return { ok: false, motivo: "Confere o número com DDD." };
  const email = limpo(k.email, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, motivo: "Confere o e-mail." };
  const instagram = limpo(k.instagram, 100)
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "").replace(/^@/, "");
  if (instagram.length < 2) return { ok: false, motivo: "Coloca seu @." };

  const u = (c.utm ?? {}) as Record<string, unknown>;
  const utm: Record<string, string> = {};
  for (const chave of CHAVES_UTM) { const v = limpo(u[chave], 200); if (v) utm[chave] = v; }

  return {
    ok: true,
    dados: {
      entrada: {
        nome, telefone, email, instagram,
        origem: "Site", formulario: NOME_DO_FORMULARIO, operacao: OPERACAO_DA_APLICACAO,
      },
      score: calcularScoreAplicacao(escolhas),
      respostas,
      utm,
    },
  };
}

/** Os campos personalizados da ficha: score, cada resposta, UTMs e a data. */
export function camposDaAplicacao(a: Aplicacao, agora = new Date()): Record<string, string> {
  const campos: Record<string, string> = { [CAMPO_SCORE]: `${a.score}/100` };
  for (const [rotulo, resposta] of a.respostas) campos[rotulo] = resposta;
  const utm = Object.entries(a.utm).map(([k, v]) => `${k}=${v}`).join(" · ");
  if (utm) campos["UTM"] = utm;
  campos["Aplicação enviada em"] = agora.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return campos;
}
