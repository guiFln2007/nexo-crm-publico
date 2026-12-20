/**
 * Recrutamento de SDR e Closer: a página pública `/vagas` e a base `Candidatos`.
 *
 * Candidato NÃO é lead. Ele não entra no documento do CRM, no pipeline nem em
 * métrica de venda: mora na tabela `candidatos` (lib/candidatos.ts), e só o
 * dono e quem tem papel de Administrador o enxergam.
 *
 * As perguntas moram aqui e valem nas duas pontas: a página recebe esta lista
 * pronta (app/vagas/route.ts) e o servidor valida o envio com ela, então as
 * duas não se desencontram. As de SDR são as do arquivo que o Gui mandou
 * (Forms.html), como estão; as de Closer trocam as específicas de SDR.
 *
 * Esta função é pura.
 */
import type { State } from "./crm";

export type Vaga = "sdr" | "closer";
export const NOMES_DAS_VAGAS: Record<Vaga, string> = { sdr: "SDR", closer: "Closer" };
export const NOME_DO_FORMULARIO_VAGAS = "Vaga SDR e Closer";
export const LINK_DAS_VAGAS = "/vagas";
export const CRIADO_EM_DAS_VAGAS = "2026-12-19T22:00:00.000Z";
export const STATUS_DO_CANDIDATO = ["Novo", "Em análise", "Entrevista", "Aprovado", "Reprovado"] as const;
export type StatusDoCandidato = (typeof STATUS_DO_CANDIDATO)[number];

type Condicao = { id: string; inicia?: string; naoInicia?: string };
export type PerguntaDaVaga = {
  id: string;
  t: string;
  k: "text" | "tel" | "email" | "one" | "many" | "area";
  o?: string[];
  h?: string;
  ph?: string;
  ac?: string;
  min?: number;
  /** Caso para responder, mostrado em destaque. */
  c?: string;
  /** Opção que pede explicação. */
  outro?: string;
  /** Opção que exclui as outras. */
  none?: string;
  /** Só aparece para estas vagas. Sem isso, aparece para as duas. */
  vagas?: Vaga[];
  /** Só aparece se TODAS as condições valerem sobre as respostas anteriores. */
  se?: Condicao[];
};

const NO_MERCADO: Condicao = { id: "mercado", naoInicia: "Ainda não" };
const SO_SDR: Vaga[] = ["sdr"];
const SO_CLOSER: Vaga[] = ["closer"];

export const PERGUNTAS_DAS_VAGAS: PerguntaDaVaga[] = [
  { id: "vaga", t: "Para qual vaga você está se candidatando?", k: "one", o: ["SDR", "Closer"], h: "SDR atende e qualifica os leads e marca as calls. Closer conduz a call e fecha a venda." },
  { id: "nome", t: "Qual é o seu nome completo?", k: "text", ac: "name" },
  { id: "whatsapp", t: "Qual é o seu WhatsApp com DDD?", k: "tel", ac: "tel-national", ph: "(11) 99999-9999" },
  { id: "email", t: "Qual é o seu melhor e-mail?", k: "email", ac: "email" },
  { id: "cidade", t: "Em qual cidade e estado você mora?", k: "text", ph: "Ex.: Goiânia, GO" },
  { id: "perfil", t: "Qual é o seu Instagram ou LinkedIn?", k: "text", ph: "@usuario ou link" },
  { id: "experiencia", vagas: SO_SDR, t: "Quanto tempo de experiência você tem como SDR, pré-vendas ou vendas?", k: "one", o: ["Ainda não tenho", "Menos de 6 meses", "De 6 meses a 1 ano", "De 1 a 2 anos", "Mais de 2 anos"] },
  { id: "experiencia_closer", vagas: SO_CLOSER, t: "Quanto tempo de experiência você tem como closer ou com vendas por call?", k: "one", o: ["Ainda não tenho", "Menos de 6 meses", "De 6 meses a 1 ano", "De 1 a 2 anos", "Mais de 2 anos"] },
  { id: "mercado", t: "Qual é a sua experiência no mercado de infoprodutos?", k: "one", o: ["Ainda não trabalhei nesse mercado", "Menos de 6 meses", "De 6 meses a 1 ano", "De 1 a 2 anos", "Mais de 2 anos"] },
  { id: "operacao", se: [NO_MERCADO], t: "Você já trabalhou dentro de alguma operação de infoprodutos?", k: "one", o: ["Sim, trabalho atualmente", "Sim, já trabalhei", "Não, só de forma independente"] },
  { id: "operacao_qual", se: [NO_MERCADO, { id: "operacao", inicia: "Sim" }], t: "Qual operação era e o que você fazia nela?", k: "area", min: 20, h: "Conte o nome da operação ou do expert, a sua função, quanto tempo ficou e por que saiu, se já saiu." },
  { id: "nicho", se: [NO_MERCADO], t: "Com quais ofertas digitais você já trabalhou?", k: "many", h: "Marque todas que se aplicam.", o: ["Mentoria ou high ticket", "Lançamento", "Agência", "Outro"], outro: "Outro" },
  // SDR
  { id: "canais", vagas: SO_SDR, t: "Por quais canais você já atendeu leads?", k: "many", h: "Marque todos que se aplicam.", o: ["WhatsApp", "Ligação", "Direct do Instagram", "Videochamada", "E-mail"], none: "Nenhum até agora" },
  { id: "volume", vagas: SO_SDR, t: "Quantos leads você costumava atender por dia?", k: "one", o: ["Nunca atendi leads", "Até 20", "De 21 a 50", "De 51 a 100", "Mais de 100"] },
  // Closer
  { id: "calls_semana", vagas: SO_CLOSER, t: "Quantas calls de venda você fazia por semana?", k: "one", o: ["Nunca fiz calls de venda", "Até 10", "De 11 a 20", "De 21 a 40", "Mais de 40"] },
  { id: "ticket", vagas: SO_CLOSER, t: "Qual foi o maior ticket que você já vendeu e qual era o seu ticket médio?", k: "text", ph: "Ex.: maior R$ 12.000, médio R$ 3.000" },
  { id: "taxa_fechamento", vagas: SO_CLOSER, t: "Qual era a sua taxa de fechamento em call?", k: "one", o: ["Ainda não tenho esse número", "Até 20%", "De 21% a 40%", "De 41% a 60%", "De 61% a 80%", "Mais de 80%"] },
  { id: "crm", t: "Você já usou CRM?", k: "one", o: ["Sim", "Não"] },
  { id: "resultado", vagas: SO_SDR, t: "Qual foi o seu melhor resultado em vendas ou atendimento?", k: "area", min: 20, h: "Use números se tiver: agendamentos, comparecimento, conversão ou vendas. Se está começando, conte um resultado de outra área." },
  { id: "resposta", vagas: SO_SDR, t: "O que você responderia para este lead?", k: "area", min: 20, c: "“Oi, vi o anúncio da mentoria. Quanto custa?”", h: "Escreva a mensagem exatamente como enviaria no WhatsApp." },
  { id: "noshow", vagas: SO_SDR, t: "O lead agendou a call com o closer e não apareceu. O que você faz?", k: "area", min: 20, h: "Conte o passo a passo, do primeiro contato até o momento em que você desiste." },
  { id: "resultado_closer", vagas: SO_CLOSER, t: "Qual foi o seu melhor resultado em vendas?", k: "area", min: 20, h: "Use números: faturamento, quantidade de vendas, taxa de fechamento, em quanto tempo." },
  { id: "objecao", vagas: SO_CLOSER, t: "O que você responde?", k: "area", min: 20, c: "O lead diz: “Gostei, mas vou pensar e te falo semana que vem.”", h: "Escreva como falaria na call." },
  { id: "diagnostico", vagas: SO_CLOSER, t: "Como você conduz uma call de diagnóstico do início ao fim?", k: "area", min: 20, h: "Conte as etapas da call, o que você pergunta e como chega na oferta." },
  { id: "horario", t: "Em quais períodos você pode trabalhar?", k: "many", h: "Marque todos que se aplicam.", o: ["Dia todo", "Manhã", "Tarde", "Noite", "Sábado", "Domingo"] },
  { id: "remuneracao", t: "Qual é a sua pretensão de ganho por mês?", k: "text", h: "Diga o valor e o formato: fixo, comissão ou os dois.", ph: "Ex.: R$ 2.000 fixo + comissão" },
  { id: "inicio", t: "Quando você pode começar?", k: "one", o: ["Imediatamente", "Em até 7 dias", "Em até 15 dias", "Em até 30 dias", "Em mais de 30 dias"] },
  { id: "proatividade", t: "Conte uma vez em que você resolveu um problema sem ninguém pedir.", k: "area", min: 20, h: "Diga qual era o problema, o que você fez e o que mudou depois." },
  { id: "crescimento", vagas: SO_SDR, t: "Onde você quer estar daqui a 1 ano?", k: "one", o: ["Ser referência como SDR", "Crescer e me desenvolver dentro de um projeto sólido", "Liderar um time comercial", "Ter o meu próprio negócio", "Ainda não sei"] },
  { id: "crescimento_closer", vagas: SO_CLOSER, t: "Onde você quer estar daqui a 1 ano?", k: "one", o: ["Ser referência como closer", "Crescer e me desenvolver dentro de um projeto sólido", "Liderar um time comercial", "Ter o meu próprio negócio", "Ainda não sei"] },
  { id: "crescer_como", t: "O que você se compromete a fazer para crescer na operação?", k: "area", min: 20, h: "Fale de rotina, metas e do que você já estuda ou treina hoje." },
  { id: "objetivo", t: "Por que você deve ser selecionado para o projeto?", k: "area", min: 20 },
];

export type Respostas = Record<string, string | string[] | undefined>;

export const vagaDaResposta = (v: unknown): Vaga | null => (v === "SDR" ? "sdr" : v === "Closer" ? "closer" : null);

/** A pergunta vale para quem respondeu assim? Mesma regra na página. */
export function aplica(q: PerguntaDaVaga, a: Respostas): boolean {
  if (q.vagas) {
    const vaga = vagaDaResposta(a.vaga);
    if (!vaga || !q.vagas.includes(vaga)) return false;
  }
  return (q.se ?? []).every((c) => {
    const v = typeof a[c.id] === "string" ? (a[c.id] as string) : "";
    if (c.inicia !== undefined && !v.startsWith(c.inicia)) return false;
    if (c.naoInicia !== undefined && (!v || v.startsWith(c.naoInicia))) return false;
    return true;
  });
}

export const digitos = (s: string) => {
  const d = (s || "").replace(/\D/g, "");
  return d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
};

/** "" = ok. Os textos são os do arquivo original. */
export function conferir(q: PerguntaDaVaga, a: Respostas): string {
  const v = a[q.id];
  if (q.k === "many") {
    const lista = Array.isArray(v) ? v : [];
    if (!lista.length) return "Marque pelo menos uma opção.";
    const validas = [...(q.o ?? []), ...(q.none ? [q.none] : [])];
    if (lista.some((x) => !validas.includes(x))) return "Opção inválida.";
    const outro = a[`${q.id}_outro`];
    if (q.outro && lista.includes(q.outro) && !(typeof outro === "string" && outro.trim())) return "Explique qual é o outro.";
    return "";
  }
  if (q.k === "one") return typeof v === "string" && (q.o ?? []).includes(v) ? "" : "Escolha uma opção.";
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return "Preencha este campo para continuar.";
  if (s.length > (q.k === "area" ? 2000 : 200)) return "Texto longo demais.";
  if (q.id === "nome" && !/\S+\s+\S+/.test(s)) return "Digite nome e sobrenome.";
  if (q.k === "tel" && !/^[1-9]{2}9?\d{8}$/.test(digitos(s))) return "Digite o DDD e o número completo.";
  if (q.k === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return "Confira o e-mail digitado.";
  if (q.min && s.length < q.min) return `Escreva um pouco mais (mínimo de ${q.min} caracteres).`;
  return "";
}

export type Candidatura = {
  vaga: Vaga;
  nome: string;
  whatsapp: string;
  email: string;
  cidade: string;
  perfil: string;
  /** [pergunta, resposta], na ordem em que a pessoa respondeu. Sem os dados de contato. */
  respostas: [string, string][];
  utm: Record<string, string>;
};

const CONTATO = new Set(["vaga", "nome", "whatsapp", "email", "cidade", "perfil"]);
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref"];

function texto(q: PerguntaDaVaga, a: Respostas): string {
  const v = a[q.id];
  if (Array.isArray(v)) {
    const outro = String(a[`${q.id}_outro`] ?? "").trim().slice(0, 500);
    return v.map((o) => (q.outro && o === q.outro ? `${o}: ${outro}` : o)).join(", ");
  }
  return String(v ?? "").trim();
}

/** Valida o envio inteiro contra as perguntas. */
export function lerCandidatura(corpo: unknown): { ok: true; dados: Candidatura } | { ok: false; motivo: string } {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const bruto = (c.respostas && typeof c.respostas === "object" ? c.respostas : {}) as Record<string, unknown>;
  const a: Respostas = {};
  for (const [k, v] of Object.entries(bruto)) {
    if (typeof v === "string") a[k] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) a[k] = v as string[];
  }
  const vaga = vagaDaResposta(a.vaga);
  if (!vaga) return { ok: false, motivo: "Escolha a vaga." };
  const lista = PERGUNTAS_DAS_VAGAS.filter((q) => aplica(q, a));
  for (const q of lista) {
    const m = conferir(q, a);
    if (m) return { ok: false, motivo: `${q.t} ${m}` };
  }
  const utmBruto = (c.utm && typeof c.utm === "object" ? c.utm : {}) as Record<string, unknown>;
  const utm: Record<string, string> = {};
  for (const k of UTM) if (typeof utmBruto[k] === "string" && utmBruto[k]) utm[k] = (utmBruto[k] as string).slice(0, 120);
  return {
    ok: true,
    dados: {
      vaga,
      nome: texto(lista.find((q) => q.id === "nome")!, a),
      whatsapp: digitos(String(a.whatsapp)),
      email: String(a.email).trim().toLowerCase(),
      cidade: String(a.cidade).trim(),
      perfil: String(a.perfil).trim(),
      respostas: lista.filter((q) => !CONTATO.has(q.id)).map((q) => [q.t, texto(q, a)] as [string, string]),
      utm,
    },
  };
}

/** O aviso no celular: lido na bandeja, então curto. Sem telefone nem e-mail. */
export function avisoDaCandidatura(vaga: Vaga, nome: string, cidade: string, id: string) {
  return {
    titulo: `Nova candidatura | Vaga de ${NOMES_DAS_VAGAS[vaga]}`,
    texto: `${nome} · ${cidade}`,
    url: "/?tela=forms",
    tag: `vaga-${id}`,
  };
}

/** Quem recebe: o dono e quem tem papel de Administrador. Os mesmos que veem a base. */
export function quemAvisarVagas(state: Pick<State, "members" | "ownerId">) {
  const vistos = new Set<string>();
  return state.members.filter((m) => {
    if (!m.active || !m.email) return false;
    const chave = m.email.trim().toLowerCase();
    if (!(m.id === state.ownerId || m.role === "Administrador") || vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}

/** Link de WhatsApp a partir dos dígitos gravados. */
export const linkDoWhatsapp = (digitosBr: string) => `https://wa.me/55${digitos(digitosBr)}`;
