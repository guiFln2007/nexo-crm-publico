// Quem está pedindo — a partir das peças mínimas do documento.
//
// A montagem do `Actor` (quem é, o que vê, se está "vendo como") era escrita
// dentro de `context()`, que só existe depois de ler e abrir o documento
// inteiro. Rota que precisa do ator mas não do documento ficava obrigada a
// pagar meio megabyte por isso.
//
// Aqui a mesma regra mora numa função pura, que recebe só o que usa: o
// usuário autenticado, a lista de membros, a de projetos e as configurações.
// `context()` passou a chamá-la também — a regra de acesso é UMA, em um lugar
// só. Duplicá-la seria aceitar que um dia as duas divergissem, e divergência
// em regra de acesso é vazamento de dado de alguém.

import { assert } from "@/lib/crm";
import { actorSimulado, papelPedido, verComoLigado } from "@/lib/ver-como";
import type { Actor, Member, State } from "@/lib/crm";
import type { AuthUser } from "@/lib/auth";

export type PecasDoAtor = {
  members: Member[];
  projects: string[];
  settings?: State["settings"];
};

/**
 * O ator do pedido.
 *
 * `aoCriarMembro` existe porque `context()` precisa EMPURRAR o membro recém
 * criado de volta para o estado que ele tem em mãos; quem só lê não precisa
 * de nada disso.
 */
export function atorDoPedido(
  request: Request,
  auth: AuthUser,
  pecas: PecasDoAtor,
  aoCriarMembro?: (m: Member) => void,
): { actor: Actor; real: Actor; verComo: string | null; member: Member } {
  const isOwner = auth.role === "admin";
  let member = pecas.members.find((m) => m.active
    && (m.id === auth.id || (!!m.email && m.email.toLowerCase() === auth.email.toLowerCase())));

  /* Dono sem linha de membro: ele é o dono do workspace pela tabela `users`,
     e não pode ficar de fora do próprio CRM. */
  if (!member && isOwner) {
    member = {
      id: auth.id, name: auth.name || auth.email, email: auth.email, role: "Administrador",
      active: true, allLeads: true, finance: true, export: true, projects: [...pecas.projects],
    } as Member;
    aoCriarMembro?.(member);
  }
  assert(member, "Você não tem acesso a este workspace.");

  const real: Actor = {
    isOwner,
    projects: isOwner ? [...pecas.projects] : (member.projects || []),
    id: member.id, name: member.name,
    role: isOwner ? "Administrador" : member.role,
    allLeads: isOwner || member.allLeads,
    finance: isOwner || member.finance,
    export: isOwner || member.export,
  };

  /* "Ver como": o papel simulado troca o Actor inteiro, então filtro de dado,
     gate de tela e validação de comando passam a valer como para a equipe. Só
     quem É Administrador consegue, e a simulação nunca acrescenta acesso. */
  const papel = papelPedido(request);
  /* `verComoLigado` só olha `settings.verComo`; o objeto mínimo basta e
     evita carregar o documento inteiro só para ler um interruptor. */
  const simulando = !!papel && real.isOwner
    && verComoLigado({ settings: pecas.settings ?? {} } as State);
  const actor = simulando ? actorSimulado(real, papel, pecas.members, pecas.projects) : real;
  return { actor, real, verComo: simulando ? papel : null, member };
}
