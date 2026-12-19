/**
 * A tela Aquisição > Formulários, montada com o que o servidor tem de verdade.
 *
 * Até 19/12 a tela era um protótipo que guardava tudo no `localStorage` do
 * navegador: o formulário do Projeto 0 aos 100k entrava no CRM e a tela
 * continuava mostrando 0, com o aviso "MVP interativo". Agora ela lê duas
 * fontes, as duas do servidor:
 *
 * - `formulario_respostas` (D1): UMA LINHA POR ENVIO, gravada por `/aplicacao`
 *   e por `/api/formulario`. É o que conta "respostas recebidas" e guarda as
 *   nove respostas de cada envio, mesmo quando a pessoa manda duas vezes;
 * - o documento do CRM: a etapa ATUAL do lead, e se ele ainda existe. Lead
 *   apagado some da tela junto com as respostas dele.
 *
 * Esta função é pura: quem chama lê o banco e entrega as linhas.
 */
import type { Actor, State } from "./crm";
import { stageName } from "./crm";
import {
  CAMPO_SCORE, CRIADO_EM_DA_APLICACAO, ETIQUETA_DA_APLICACAO, NOME_DO_FORMULARIO,
  OPERACAO_DA_APLICACAO, PERGUNTAS_APLICACAO,
} from "./aplicacao";

/** Score a partir do qual a pessoa conta como "interesse quente". */
export const CORTE_QUENTE = 70;
export const CRITERIO_QUENTE = `Score ${CORTE_QUENTE} ou mais (de 100) no ${NOME_DO_FORMULARIO}`;

export type RespostaGravada = {
  id: string;
  formulario: string;
  operacao: string;
  dealId: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  instagram: string | null;
  score: number | null;
  respostas: [string, string][];
  utm: Record<string, string>;
  origem: string | null;
  /** ISO. */
  em: string;
};

export type FormularioDoPainel = {
  nome: string;
  operacao: string;
  /** Caminho público, quando o formulário mora dentro do CRM. */
  link: string | null;
  ativo: boolean;
  criadoEm: string;
  respostas: number;
  pessoas: number;
  quentes: number;
  temScore: boolean;
};

export type EntradaDoPainel = RespostaGravada & { etapa: string; etapaNome: string; quente: boolean; reenvio: boolean };

export type Painel = {
  formularios: FormularioDoPainel[];
  totais: { pessoas: number; respostas: number; quentes: number; formularios: number };
  corteQuente: number;
  criterioQuente: string;
  entradas: EntradaDoPainel[];
};

const ROTULOS_DA_APLICACAO = new Set(PERGUNTAS_APLICACAO.flatMap((q) => ("rotulo" in q && q.rotulo ? [q.rotulo] : [])));

/**
 * Lead do formulário que entrou ANTES de a tabela existir: a ficha já tem o
 * score e as respostas, então a entrada é refeita a partir dela, uma só.
 */
function entradaDaFicha(state: State, dealId: string): RespostaGravada | null {
  const d = state.deals.find((x) => x.id === dealId);
  if (!d) return null;
  const c = state.contacts.find((x) => x.id === d.contactId);
  const score = Number.parseInt(String(d.fields?.[CAMPO_SCORE] ?? ""), 10);
  const utm: Record<string, string> = {};
  for (const par of String(d.fields?.UTM ?? "").split(" · ")) {
    const i = par.indexOf("=");
    if (i > 0) utm[par.slice(0, i)] = par.slice(i + 1);
  }
  return {
    id: `ficha:${d.id}`, formulario: NOME_DO_FORMULARIO, operacao: d.project, dealId: d.id,
    nome: c?.name ?? "Sem nome", email: c?.email || null, telefone: c?.phone || null, instagram: c?.instagram || null,
    score: Number.isFinite(score) ? score : null,
    respostas: Object.entries(d.fields ?? {}).filter(([k]) => ROTULOS_DA_APLICACAO.has(k)) as [string, string][],
    utm, origem: utm.utm_source || null, em: d.createdAt,
  };
}

export function montarPainel(linhas: RespostaGravada[], state: State, actor: Actor, operacao?: string): Painel {
  const podeOperacao = (p: string) => (actor.isOwner || actor.projects.includes(p)) && (!operacao || p === operacao);
  const arquivados = new Set(state.reset?.cards ?? []);
  const vivo = new Map(state.deals.filter((d) => !d.deletedAt && !arquivados.has(d.id)).map((d) => [d.id, d]));

  const todas = [...linhas];
  const comLinha = new Set(linhas.map((l) => l.dealId));
  for (const d of vivo.values()) {
    if (d.tags.includes(ETIQUETA_DA_APLICACAO) && !comLinha.has(d.id)) {
      const e = entradaDaFicha(state, d.id);
      if (e) todas.push(e);
    }
  }

  const visiveis = todas
    .filter((l) => vivo.has(l.dealId) && podeOperacao(vivo.get(l.dealId)!.project))
    .sort((a, b) => b.em.localeCompare(a.em));

  // Reenvio: a mesma pessoa mandou de novo. Conta como resposta, não como pessoa.
  const vistos = new Set<string>();
  const entradas: EntradaDoPainel[] = [...visiveis].reverse().map((l) => {
    const chave = `${l.formulario}\u0000${l.dealId}`;
    const reenvio = vistos.has(chave);
    vistos.add(chave);
    const d = vivo.get(l.dealId)!;
    return { ...l, etapa: d.stage, etapaNome: stageName(d.stage), quente: (l.score ?? -1) >= CORTE_QUENTE, reenvio };
  }).reverse();

  // A pessoa vale pelo envio COM SCORE mais recente dela: quem mandou 50 e
  // depois 80 é quente; e um formulário sem score depois não a esfria.
  const pessoas = new Set(entradas.map((e) => e.dealId));
  const ultimoScore = new Map<string, EntradaDoPainel>();
  for (const e of entradas) if (e.score !== null && !ultimoScore.has(e.dealId)) ultimoScore.set(e.dealId, e);

  const porNome = new Map<string, FormularioDoPainel>();
  const garantir = (nome: string, op: string, primeiro: string) => {
    let f = porNome.get(nome);
    if (!f) {
      f = { nome, operacao: op, link: null, ativo: true, criadoEm: primeiro, respostas: 0, pessoas: 0, quentes: 0, temScore: false };
      porNome.set(nome, f);
    }
    return f;
  };
  if (podeOperacao(OPERACAO_DA_APLICACAO)) {
    Object.assign(garantir(NOME_DO_FORMULARIO, OPERACAO_DA_APLICACAO, CRIADO_EM_DA_APLICACAO), { link: "/aplicacao", temScore: true, criadoEm: CRIADO_EM_DA_APLICACAO });
  }
  const pessoasDoForm = new Map<string, Map<string, EntradaDoPainel>>();
  for (const e of entradas) {
    const f = garantir(e.formulario, e.operacao, e.em);
    f.respostas += 1;
    if (e.em < f.criadoEm && f.nome !== NOME_DO_FORMULARIO) f.criadoEm = e.em;
    if (e.score !== null) f.temScore = true;
    const m = pessoasDoForm.get(f.nome) ?? new Map<string, EntradaDoPainel>();
    if (!m.has(e.dealId)) m.set(e.dealId, e);
    pessoasDoForm.set(f.nome, m);
  }
  for (const f of porNome.values()) {
    const m = pessoasDoForm.get(f.nome) ?? new Map();
    f.pessoas = m.size;
    f.quentes = [...m.values()].filter((e) => e.quente).length;
  }
  const formularios = [...porNome.values()].sort((a, b) => (a.link ? -1 : 0) - (b.link ? -1 : 0) || b.respostas - a.respostas);

  return {
    formularios,
    totais: {
      pessoas: pessoas.size,
      respostas: entradas.length,
      quentes: [...ultimoScore.values()].filter((e) => e.quente).length,
      formularios: formularios.length,
    },
    corteQuente: CORTE_QUENTE,
    criterioQuente: CRITERIO_QUENTE,
    entradas,
  };
}
