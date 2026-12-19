// "Ver como": o Administrador olha o CRM com os olhos de um SDR ou de um Closer.
//
// A regra de ouro: isto NÃO é maquiagem de interface. O papel simulado entra no
// `Actor` que o servidor usa para filtrar o documento, liberar tela e aceitar
// comando. Esconder item de menu não fecha o endereço do endpoint — quem quiser
// conferir o que a equipe vê precisa ver o mesmo que o servidor entrega a ela.
//
// Três travas, porque isto mexe em quem vê o quê:
//  - só quem é dono/Administrador de verdade pode simular;
//  - a simulação só RETIRA acesso, nunca acrescenta;
//  - fica atrás de `settings.verComo`, que o dono desliga na Administração.
import type { Actor, Member, Role, State } from "./crm";

export const PAPEIS_SIMULAVEIS = ["SDR", "Closer"] as const;
export type PapelSimulado = (typeof PAPEIS_SIMULAVEIS)[number];
export const COOKIE_VER_COMO = "nexo_ver_como";

/** Lê o papel pedido no cookie da sessão. Qualquer outro valor é ignorado. */
export function papelPedido(request: Request): PapelSimulado | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const parte of header.split(";")) {
    const [nome, ...resto] = parte.trim().split("=");
    if (nome !== COOKIE_VER_COMO) continue;
    const valor = decodeURIComponent(resto.join("="));
    return (PAPEIS_SIMULAVEIS as readonly string[]).includes(valor) ? (valor as PapelSimulado) : null;
  }
  return null;
}

export const verComoLigado = (state: State) => (state.settings as { verComo?: boolean }).verComo !== false;

/**
 * O Actor que o servidor passa a usar enquanto a simulação está ligada.
 *
 * A identidade é de quem exerce a função na operação (o SDR de verdade, se
 * houver um), porque a pergunta que isto responde é "o que o Kaio vê?" — e a
 * resposta depende dos leads que são dele. As permissões, porém, são as do
 * papel, não as da pessoa: Caio e Kaio são Administradores hoje, e simular com
 * o acesso deles mostraria a tela de Administrador de novo.
 */
export function actorSimulado(real: Actor, papel: PapelSimulado, members: Member[], projects: string[]): Actor {
  const dono = members.find((m) => m.active && (m as { funcao?: string }).funcao === papel)
    ?? members.find((m) => m.active && m.role === papel);
  return {
    isOwner: false,
    role: papel as Role,
    id: dono?.id ?? real.id,
    name: dono?.name ?? real.name,
    // Sem operação liberada a pessoa não vê nada, e o que se quer ver é a
    // operação. Fora isso, tudo no mínimo: é assim que um cadastro novo nasce.
    projects: dono?.projects?.length ? [...dono.projects] : [...projects],
    allLeads: false, finance: false, export: false,
  };
}
