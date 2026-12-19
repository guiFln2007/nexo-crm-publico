// Quem enxerga cada tela. Uma fonte só, três usos.
//
// Antes disso a permissão morava em dois lugares que não conversavam: o estado
// era filtrado no servidor (visibleState) e o menu era montado no navegador.
// Quem digitasse #finance na barra de endereço abria a tela — vazia, porque o
// servidor não mandava as vendas, mas abria. O risco real não era essa tela: era
// a próxima tela que alguém criasse esquecendo de filtrar o dado dela.
//
// Agora a tabela abaixo é a única resposta para "quem vê o quê", e vale nos três
// lugares: ao montar o menu, ao entrar numa tela pelo endereço, e no servidor,
// antes de qualquer endpoint daquela tela responder.
import type { Actor, Role } from "./crm";

export type Tela =
  | "operations" | "dashboard" | "pipeline" | "leads" | "forms" | "courses"
  | "inbox" | "agenda" | "followupInfinite" | "success" | "training"
  | "operationMap" | "metricas" | "tasks" | "finance" | "compradores" | "experiments"
  | "funnels" | "automations" | "integrations" | "team" | "admin" | "appearance" | "lixeira"
  | "pagamentos" | "iscas";

/** Papel de quem manda na operação. O dono entra aqui sempre. */
export const ehAdmin = (a: Actor) => a.isOwner || a.role === "Administrador";

const GESTAO: Role[] = ["Administrador", "Gestor"];
const VENDAS: Role[] = ["Administrador", "Gestor", "SDR", "Closer"];
const TODOS: Role[] = ["Administrador", "Gestor", "SDR", "Closer", "Suporte/CS", "Editor"];

/**
 * `papeis` é quem entra. `soAdmin` fecha a tela para o dono e para quem tem o
 * papel de Administrador, independente de papel — é o caso de financeiro,
 * equipe, administração e integrações.
 *
 * `desligada` tira a tela do produto para TODO mundo, o dono inclusive, e por
 * isso é lida antes de qualquer outra regra: menu, endereço, "Ver como" e o
 * gate do servidor param no mesmo lugar. O código da tela continua aqui;
 * religar é apagar esta linha.
 */
export const TELAS: Record<Tela, { papeis: Role[]; soAdmin?: true; desligada?: true }> = {
  operations: { papeis: GESTAO },
  // A Visão geral é a única tela com o número da empresa inteira, e isso é de
  // propósito: desde 20/11 todo mundo da equipe vê o faturamento do dia, para
  // a meta ser a mesma para todos. O resto do CRM continua individual.
  dashboard: { papeis: VENDAS },
  pipeline: { papeis: VENDAS },
  leads: { papeis: VENDAS },
  forms: { papeis: GESTAO },
  courses: { papeis: [...GESTAO, "Editor"] },
  // Conversas saiu do produto em 19/11/2026: ninguém usava a caixa de entrada.
  // Sai junto /api/instagram/enviar, que é a rota dela (ver ROTAS abaixo).
  inbox: { papeis: [], desligada: true },
  agenda: { papeis: VENDAS },
  followupInfinite: { papeis: VENDAS },
  success: { papeis: [...GESTAO, "Suporte/CS"] },
  training: { papeis: TODOS },
  operationMap: { papeis: GESTAO },
  // Vendedor entra para ver o proprio numero; quem e dele e quem e da
  // equipe quem decide e /api/metricas, no servidor.
  metricas: { papeis: [...GESTAO, "SDR", "Closer"] },
  tasks: { papeis: VENDAS },
  finance: { papeis: [], soAdmin: true },
  compradores: { papeis: [...GESTAO, "Suporte/CS"] },
  experiments: { papeis: GESTAO },
  funnels: { papeis: GESTAO },
  /* Iscas é de quem decide o que postar, e de quem atribui o lead: gestão e
     vendas. Nao tem dado sensivel — e numero de post, nao de gente. */
  iscas: { papeis: VENDAS },
  /* Desligadas em 20/11.
     Automações: ninguém usava, e a tela ainda oferecia criar regra.
     Lixeira: a lista quebrava a página inteira quando o contato de um card
     removido não vinha no documento visível (os 116 cards da importação). A
     exclusão continua SUAVE — nada é apagado, e restaurar se faz por script. */
  automations: { papeis: GESTAO, desligada: true },
  integrations: { papeis: [], soAdmin: true },
  team: { papeis: [], soAdmin: true },
  admin: { papeis: [], soAdmin: true },
  /* Salário e Pix da equipe. `soAdmin` fecha para todo papel que não seja
     Administrador, o Gestor inclusive: gestor cuida de operação, não de folha. */
  pagamentos: { papeis: [], soAdmin: true },
  appearance: { papeis: TODOS },
  lixeira: { papeis: VENDAS, desligada: true },
};

export function podeVerTela(tela: Tela, a: Actor): boolean {
  const regra = TELAS[tela];
  if (!regra) return false;
  if (regra.desligada) return false;
  if (ehAdmin(a)) return true;
  if (regra.soAdmin) return false;
  return regra.papeis.includes(a.role);
}

/** Primeira tela que a pessoa pode abrir, para quando o endereço não serve. */
export function telaInicial(a: Actor): Tela {
  const ordem: Tela[] = ["dashboard", "pipeline", "success", "training", "appearance"];
  return ordem.find((t) => podeVerTela(t, a)) ?? "appearance";
}

/**
 * Endpoint → tela. O gate do servidor lê daqui, para não existir a situação de
 * esconder o botão e deixar a API aberta. Prefixo, na ordem: o mais específico
 * primeiro.
 */
const ROTAS: [string, Tela][] = [
  ["/api/pagamentos", "pagamentos"],
  ["/api/iscas", "iscas"],
  ["/api/equipe", "team"],
  // O desempenho da equipe vive dentro da tela `experiments` (no menu:
  // Desempenho), mas e mais fechado do que ela: aqui o gate e o da tela, e a
  // rota ainda exige ser dono ou Administrador por conta propria (Gestor abre
  // a aba Experimentos, nao o painel).
  ["/api/desempenho", "experiments"],
  ["/api/compradores", "compradores"],
  ["/api/formularios", "forms"],
  // Candidatos: o gate da tela deixa o Gestor passar, a rota exige admin.
  ["/api/candidatos", "forms"],
  ["/api/instagram/enviar", "inbox"],
  ["/api/ia", "admin"],
  ["/api/metricas", "metricas"],
  ["/api/produtos", "admin"],
  ["/api/importar", "admin"],
  ["/api/sync", "admin"],
  ["/api/fontes", "integrations"],
  ["/api/integrations", "integrations"],
  ["/api/automations", "automations"],
  ["/api/success", "success"],
  ["/api/training", "training"],
  ["/api/followup", "followupInfinite"],
];

export function telaDaRota(pathname: string): Tela | null {
  for (const [prefixo, tela] of ROTAS) if (pathname === prefixo || pathname.startsWith(`${prefixo}/`)) return tela;
  return null;
}

/**
 * Exportar é do admin, e ponto: a flag `export` do perfil não abre mais essa
 * porta. Quem decide de verdade é /api/exportar, que recusa qualquer um que
 * não seja admin — aqui é só para o botão não aparecer à toa.
 */
export const podeExportar = (a: Actor) => a.isOwner;
