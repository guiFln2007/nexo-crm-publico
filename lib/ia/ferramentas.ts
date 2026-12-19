// As ferramentas que a IA do CRM pode usar.
//
// TRÊS REGRAS, E ELAS SÃO O PROJETO INTEIRO
//
// 1. Só leitura. Nenhuma ferramenta escreve, move lead, manda mensagem ou
//    apaga nada. Se um dia precisar escrever, isso passa por uma confirmação
//    na tela, não por uma resposta de modelo.
//
// 2. O número é calculado aqui, pelo mesmo código da tela. O modelo recebe o
//    resultado pronto e escreve a frase em volta. Ele não soma, não divide e
//    não estima — modelo de linguagem erra conta com naturalidade, e uma conta
//    errada sobre comissão vira discussão com gente de verdade.
//
// 3. Nada de dado pessoal de cliente sai daqui. Nome, e-mail, telefone e texto
//    de conversa ficam no banco. O que sobe é agregado: quantos, quanto, qual
//    etapa, qual motivo. `semDadoPessoal` é a peneira, e tem teste.
import type { State } from "../crm";
import { calcular, type Filtro, type VendaExterna } from "../metricas";

export type Ferramenta = {
  nome: string;
  descricao: string;
  entrada: Record<string, { tipo: "string" | "number"; descricao: string; obrigatorio?: boolean }>;
};

/** O catálogo que vai no pedido ao modelo. */
export const FERRAMENTAS: Ferramenta[] = [
  {
    nome: "metricas_periodo",
    descricao: "Números de SDR, closer, funil, origem e comissão num período. Use para qualquer pergunta sobre desempenho da equipe.",
    entrada: {
      de: { tipo: "string", descricao: "data inicial, AAAA-MM-DD", obrigatorio: true },
      ate: { tipo: "string", descricao: "data final, AAAA-MM-DD", obrigatorio: true },
      operacao: { tipo: "string", descricao: "nome da operação; vazio para todas" },
    },
  },
  {
    nome: "resumo_vendas",
    descricao: "Vendas por linha de produto e plataforma, com bruto e quantidade. Use para perguntas sobre faturamento.",
    entrada: {
      dias: { tipo: "number", descricao: "janela em dias, contada de hoje para trás", obrigatorio: true },
    },
  },
  {
    nome: "estado_do_pipeline",
    descricao: "Quantos leads há em cada etapa agora, e quantos estão parados. Use para perguntas sobre o momento presente.",
    entrada: {
      operacao: { tipo: "string", descricao: "nome da operação; vazio para todas" },
    },
  },
  {
    nome: "produtos_por_operacao",
    descricao: "Quais produtos pertencem a cada operação e quanto cada um vendeu.",
    entrada: {},
  },
];

/**
 * Peneira: nada que identifique uma pessoa de fora passa daqui para cima.
 *
 * Remove por chave (nome, e-mail, telefone, documento, texto de mensagem) em
 * qualquer profundidade. Nome de quem é da equipe continua: a pergunta "quanto
 * o closer fulano fechou" precisa dele, e ele é interno.
 */
const CHAVES_PROIBIDAS = new Set([
  "email", "phone", "telefone", "document", "documento", "cpf", "instagram",
  "text", "texto", "mensagem", "contato", "buyer", "comprador", "customer",
]);

export function semDadoPessoal<T>(valor: T): T {
  if (Array.isArray(valor)) return valor.map((v) => semDadoPessoal(v)) as unknown as T;
  if (valor && typeof valor === "object") {
    const saida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (CHAVES_PROIBIDAS.has(k.toLowerCase())) continue;
      saida[k] = semDadoPessoal(v);
    }
    return saida as unknown as T;
  }
  return valor;
}

const hoje = () => new Date().toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

export type Contexto = {
  state: State;
  vendasDeLeads: VendaExterna[];
  /** Agregados que só existem no banco relacional. Quem chama injeta. */
  vendasPorLinha: { line: string; platform: string; vendas: number; pagas: number; brutoCents: number }[];
  produtos: { nome: string; operacao: string; plataforma: string; vendas: number; brutoCents: number }[];
};

/** Executa uma ferramenta. Devolve sempre objeto já peneirado. */
export function executar(nome: string, args: Record<string, unknown>, ctx: Contexto): unknown {
  if (nome === "metricas_periodo") {
    const filtro: Filtro = {
      de: `${String(args.de ?? diasAtras(30))}T00:00:00.000Z`,
      ate: `${String(args.ate ?? hoje())}T23:59:59.999Z`,
      operacao: args.operacao ? String(args.operacao) : undefined,
    };
    const m = calcular(ctx.state, ctx.vendasDeLeads, filtro);
    return semDadoPessoal({
      periodo: { de: args.de ?? diasAtras(30), ate: args.ate ?? hoje() },
      funil: m.funil,
      totais: m.totais,
      sdrs: m.sdrs.map((s) => ({
        nome: s.nome, conversas: s.conversas, qualificados: s.qualificados, temperatura: s.temperatura,
        callsMarcadas: s.callsMarcadas, callsFeitas: s.callsFeitas, noShow: s.noShow,
        devolvidas: s.devolvidas, wins: s.wins, valorGeradoCents: s.valorGeradoCents,
        primeiraRespostaMin: s.primeiraRespostaMin,
      })),
      closers: m.closers.map((c) => ({
        nome: c.nome, callsFeitas: c.callsFeitas, wins: c.wins, losses: c.losses, emFup: c.emFup,
        fupsAtrasados: c.fupsAtrasados, conversao: c.conversao, valorVendidoCents: c.valorVendidoCents,
        ticketMedioCents: c.ticketMedioCents, motivosLoss: c.motivosLoss, estornadoCents: c.estornadoCents,
      })),
      origens: m.origens,
      comissoes: m.comissoes.configurada
        ? m.comissoes
        : { configurada: false, aviso: "Percentuais não preenchidos em Administração → Divisão e comissões. Não calcule comissão: diga que falta configurar." },
      leadsParados: m.leadsParados.length,
    });
  }

  if (nome === "resumo_vendas") {
    const dias = Math.max(1, Math.min(365, Number(args.dias) || 30));
    return semDadoPessoal({ janelaDias: dias, porLinha: ctx.vendasPorLinha });
  }

  if (nome === "estado_do_pipeline") {
    const operacao = args.operacao ? String(args.operacao) : null;
    const deals = ctx.state.deals.filter((d) => !operacao || d.project === operacao);
    const porEtapa: Record<string, number> = {};
    for (const d of deals) porEtapa[d.stage] = (porEtapa[d.stage] ?? 0) + 1;
    const agora = Date.now();
    const parados = deals.filter((d) => !["won", "lost"].includes(d.stage)
      && agora - Date.parse(d.updatedAt) > 2 * 86_400_000).length;
    return semDadoPessoal({ operacao: operacao ?? "todas", porEtapa, leadsParados: parados, total: deals.length });
  }

  if (nome === "produtos_por_operacao") return semDadoPessoal({ produtos: ctx.produtos });

  return { erro: `ferramenta desconhecida: ${nome}` };
}

/** O que a IA pode e não pode fazer, dito para ela. */
export const INSTRUCAO = `Você responde sobre a operação comercial do AXO CRM.

Regras:
- Todo número vem das ferramentas. Não calcule, não estime, não arredonde para "mais ou menos".
- Se a ferramenta não trouxe o dado, diga que não tem o dado. Não preencha com suposição.
- Comissão só existe se vier marcada como configurada. Caso contrário, diga que falta preencher a Divisão em Administração.
- Você não tem acesso a nome, e-mail, telefone ou conversa de cliente, e não deve pedir.
- Responda curto, em português do Brasil, com o número antes da explicação.`;
