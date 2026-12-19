// Entrada de lead por formulário, e o aviso para o SDR.
//
// A página de captura (landing, isca, formulário de aplicação) chama
// `POST /api/formulario` com um token. O lead entra no pipeline pelo MESMO
// comando que a tela usa — `lead.save` —, e não por um caminho paralelo: é ele
// que já sabe achar contato repetido por telefone, e-mail ou @ e que respeita
// a operação.
//
// Por que o aviso não sai de dentro do comando: `mutateState` é síncrono e
// puro, decide o que muda no documento e não fala com a rede. Quem avisa é a
// rota, DEPOIS de o documento estar salvo — aviso de lead que não entrou é
// pior do que lead sem aviso. É a mesma divisão de `avisar-call.ts`.
//
// QUEM RECEBE
//
// O SDR do lead, quando ele já tem um: formulário preenchido por quem já está
// na base é notícia de quem cuida daquela pessoa. Lead novo não tem SDR — o
// rodízio está desligado —, e aí o aviso vai para TODOS os SDRs ativos. Um
// formulário que não avisa ninguém é um lead que esfria.
import { uid, type Actor, type Member, type State } from "./crm";
import { mutateState } from "./commands";
import { chaveDoTelefone } from "./telefone";

export type EntradaDeFormulario = {
  nome: string;
  telefone?: string | null;
  email?: string | null;
  instagram?: string | null;
  origem?: string | null;
  formulario?: string | null;
  operacao?: string | null;
};

/** Compara token em tempo constante (o do cron, o do formulário). */
export function mesmoToken(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

const limpo = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Valida e normaliza o que a página mandou. Devolve `null` com o motivo. */
export function lerEntrada(corpo: unknown): { ok: true; dados: EntradaDeFormulario } | { ok: false; motivo: string } {
  const c = (corpo ?? {}) as Record<string, unknown>;
  const nome = limpo(c.nome || c.name);
  if (nome.length < 2) return { ok: false, motivo: "Informe o nome de quem preencheu." };
  if (nome.length > 120) return { ok: false, motivo: "Nome longo demais." };
  const telefone = limpo(c.telefone || c.phone);
  const email = limpo(c.email).toLowerCase();
  const instagram = limpo(c.instagram).replace(/^@/, "");
  // Sem nenhuma forma de falar com a pessoa, o lead nasce morto e ainda ocupa
  // o pipeline. Melhor recusar na porta do que encher o quadro.
  if (!telefone && !email && !instagram) return { ok: false, motivo: "Informe telefone, e-mail ou Instagram." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, motivo: "E-mail inválido." };
  return {
    ok: true,
    dados: {
      nome, telefone: telefone || null, email: email || null, instagram: instagram || null,
      origem: limpo(c.origem || c.source) || null,
      formulario: limpo(c.formulario || c.form) || null,
      operacao: limpo(c.operacao || c.project) || null,
    },
  };
}

/* A origem do lead é uma LISTA FECHADA no `lead.save` — `Instagram`,
   `WhatsApp`, `E-mail`, `TikTok`, `Indicação`, `Site` —, e qualquer outra
   coisa derruba o comando com "Origem inválida.". A página de captura manda o
   que quiser ("isca-pdf", "Teste AXO", vazio), então o texto dela é traduzido
   aqui para um valor que existe; o nome do formulário vai inteiro para o aviso
   e para a auditoria, que são texto livre.
   Isto foi um bug no ar: a rota mandava `source: "Formulário"` e a primeira
   chamada de verdade respondeu 400. */
const ORIGENS = ["Instagram", "WhatsApp", "E-mail", "TikTok", "Indicação", "Site"] as const;

export function origemValida(bruta: string | null | undefined): typeof ORIGENS[number] {
  const v = (bruta || "").trim().toLowerCase();
  const achou = ORIGENS.find((o) => o.toLowerCase() === v);
  if (achou) return achou;
  if (/insta|ig\b/.test(v)) return "Instagram";
  if (/whats|zap/.test(v)) return "WhatsApp";
  if (/tiktok|tik tok/.test(v)) return "TikTok";
  if (/mail|e-?mail/.test(v)) return "E-mail";
  if (/indica/.test(v)) return "Indicação";
  // Formulário é formulário de página: quando não dá para saber, é "Site".
  return "Site";
}

/** O lead que já existe para essa pessoa, se existir. Mesma regra do `lead.save`. */
export function leadExistente(state: State, d: EntradaDeFormulario, operacao: string) {
  const tel = chaveDoTelefone(d.telefone);
  const email = (d.email || "").toLowerCase();
  const ig = (d.instagram || "").toLowerCase();
  const contato = state.contacts.find((c) => c.project === operacao && (
    (tel && chaveDoTelefone(c.phone) === tel)
    || (email && (c.email || "").toLowerCase() === email)
    || (ig && (c.instagram || "").replace(/^@/, "").toLowerCase() === ig)
  ));
  if (!contato) return null;
  /* Só card VIVO conta como "já está na base". Card na lixeira ou arquivado
     no reset não aparece para ninguém: atualizar ele seria responder o
     formulário num card invisível. Nesses casos nasce card novo, e o
     `lead.save` reaproveita o contato. */
  const arquivados = new Set(state.reset?.cards || []);
  return state.deals.find((x) => x.contactId === contato.id && !x.deletedAt && !arquivados.has(x.id)) ?? null;
}

export type ExtrasDoFormulario = {
  /** Nome da origem de funil (lista de `templates`). Semeada se faltar. */
  funil?: string;
  /** Campos personalizados gravados na ficha (sobrescrevem os de mesmo nome). */
  campos?: Record<string, string>;
  /** Etiqueta posta no card. */
  etiqueta?: string;
  /** Complemento da linha do histórico (ex.: "score 72/100"). */
  historico?: string;
};

export type FormularioGravado = { state: State; dealId: string; jaEra: boolean; dono: string | null; operacao: string };

/**
 * O que um formulário faz no documento do CRM, sem falar com o banco.
 *
 * Lead novo entra pelo `lead.save`, o mesmo comando da tela, em "Em conversa".
 * Lead que JÁ existe NÃO passa pelo `lead.save`: aquele comando é o "salvar"
 * da ficha inteira e reescreve o que não veio no pedido — produto, valor,
 * anotações, etiquetas e o closer (para o ator dono, `closerId` ausente vira
 * vazio). Um formulário repetido apagava o trabalho do SDR. Aqui o card fica
 * onde está: o contato ganha só o dado que faltava, a ficha ganha as respostas
 * novas e o histórico registra que a pessoa preencheu de novo.
 *
 * Recebe um estado que pode ser alterado (a rota acabou de ler do banco).
 */
export function aplicarFormulario(state: State, d: EntradaDeFormulario, extras: ExtrasDoFormulario = {}): FormularioGravado {
  const pedida = (d.operacao || "").toLocaleLowerCase("pt-BR");
  const operacao = (d.operacao && state.projects.includes(d.operacao) ? d.operacao : null)
    ?? (pedida ? state.projects.find((p) => p.toLocaleLowerCase("pt-BR") === pedida) : null)
    ?? state.projects[0];
  if (!operacao) throw new Error("Workspace sem operação.");
  /* Ator do sistema, igual ao da automação na nuvem: dono, para o comando
     não barrar o lead por permissão de operação. Quem autoriza é a rota. */
  const actor = {
    id: state.ownerId, name: "Formulário", role: "Administrador", isOwner: true,
    projects: state.projects, allLeads: true, finance: false, export: false,
  } as unknown as Actor;
  const agora = new Date().toISOString();
  let s = state;

  let funnelId: string | undefined;
  if (extras.funil) {
    const nome = extras.funil.toLocaleLowerCase("pt-BR");
    const acha = () => s.funnels.find((f) => f.project === operacao && f.name.toLocaleLowerCase("pt-BR") === nome);
    // Origem nova em operação que já existe: `funnel.defaults` é idempotente.
    if (!acha()) s = mutateState(s, { type: "funnel.defaults", payload: { project: operacao } }, actor) as State;
    const f = acha();
    // Origem arquivada na tela de Aquisição não recebe lead novo.
    if (f?.active) funnelId = f.id;
  }

  const antes = leadExistente(s, d, operacao);
  const linha = `${d.nome} preencheu o formulário${d.formulario ? ` (${d.formulario})` : ""}${extras.historico ? ` · ${extras.historico}` : ""}`;
  let dealId: string;

  if (antes) {
    const deal = s.deals.find((x) => x.id === antes.id)!;
    const c = s.contacts.find((x) => x.id === deal.contactId);
    if (c) {
      if (!c.phone && d.telefone) c.phone = d.telefone;
      if (!c.email && d.email) c.email = d.email;
      if (!c.instagram && d.instagram) c.instagram = d.instagram;
    }
    deal.fields = { ...(deal.fields || {}), ...(extras.campos || {}) };
    if (extras.etiqueta && !deal.tags.includes(extras.etiqueta)) deal.tags = [...deal.tags, extras.etiqueta].slice(0, 10);
    deal.history.unshift({ id: uid(), at: agora, actor: "Formulário", text: `${linha}. Já estava no CRM: respostas atualizadas na ficha.` });
    deal.history = deal.history.slice(0, 200);
    deal.updatedAt = agora;
    dealId = deal.id;
  } else {
    const ids = new Set(s.deals.map((x) => x.id));
    s = mutateState(s, {
      type: "lead.save",
      payload: {
        project: operacao, name: d.nome,
        phone: d.telefone ?? "", email: d.email ?? "", instagram: d.instagram ?? "",
        source: origemValida(d.origem), stage: "conversation",
        ...(funnelId ? { funnelId } : {}),
        ...(extras.etiqueta ? { tags: [extras.etiqueta] } : {}),
      },
    }, actor) as State;
    const deal = s.deals.find((x) => !ids.has(x.id));
    if (!deal) throw new Error("O lead não foi criado.");
    deal.fields = { ...(deal.fields || {}), ...(extras.campos || {}) };
    deal.history.unshift({ id: uid(), at: agora, actor: "Formulário", text: linha });
    dealId = deal.id;
  }

  s.audit.unshift({ id: uid(), at: agora, actor: "Formulário", text: linha, project: operacao } as State["audit"][number]);
  return { state: s, dealId, jaEra: !!antes, dono: antes ? (antes.sdrId || antes.ownerId || null) : null, operacao };
}

/**
 * Para quem vai o aviso. O SDR do lead quando há um; senão, todos os SDRs
 * ativos. Administrador que atua como SDR (`funcao`) entra no rateio, porque
 * no cadastro desta operação é assim que Caio e Kaio aparecem.
 */
export function quemAvisar(state: State, dono: string | null | undefined): Member[] {
  const ativos = state.members.filter((m) => m.active && m.email);
  if (dono) {
    const resp = ativos.find((m) => m.id === dono);
    if (resp) return [resp];
  }
  return ativos.filter((m) => m.role === "SDR" || m.funcao === "SDR");
}

/**
 * Quem recebe o aviso da aplicação do Projeto 0 aos 100k: o dono, quem tem
 * cargo de Administrador e todo SDR ativo. Aplicação é lead quente de
 * mentoria; avisar só o SDR do card deixaria o dono sabendo pelo quadro.
 * Uma pessoa, um aviso: o e-mail é a chave do aparelho (`avisarPessoa`).
 */
export function quemAvisarAplicacao(state: State): Member[] {
  const vistos = new Set<string>();
  return state.members.filter((m) => {
    if (!m.active || !m.email) return false;
    const entra = m.id === state.ownerId || m.role === "Administrador" || m.role === "SDR" || m.funcao === "SDR";
    const chave = m.email.trim().toLowerCase();
    if (!entra || vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}

export function avisoDaAplicacao(nome: string, score: number, jaEra: boolean, dealId: string) {
  return {
    titulo: "Novo lead | Projeto 0 aos 100k",
    texto: `${nome} · score ${score}/100${jaEra ? " · já estava no CRM" : ""}`,
    // Tocar abre a ficha direto (o mesmo atalho do e-mail de call).
    url: `/?lead=${encodeURIComponent(dealId)}`,
    tag: `aplicacao-${dealId}`,
  };
}

/** O texto do aviso. Curto: ele é lido na bandeja do celular, não na tela. */
export function avisoDoFormulario(d: EntradaDeFormulario, jaEraDaBase: boolean) {
  const de = d.formulario ? ` · ${d.formulario}` : d.origem ? ` · ${d.origem}` : "";
  return {
    titulo: jaEraDaBase ? "Lead da base preencheu de novo" : "Formulário preenchido",
    texto: `${d.nome} preencheu o formulário${de}`,
    url: "/?tela=pipeline",
    // Uma tag por pessoa: dois envios da mesma pessoa trocam o aviso em vez de
    // empilhar; envios de pessoas diferentes continuam sendo avisos separados.
    tag: `form-${chaveDoTelefone(d.telefone) || d.email || d.instagram || d.nome}`,
  };
}
