// Telefone: normalizar e descobrir se o lead já está no CRM.
//
// O mesmo número é escrito de seis formas pela equipe — "(11) 98877-6655",
// "11988776655", "+55 11 98877 6655", "5511988776655" — e comparar texto com
// texto não acha nada. Então tudo vira dígito, com o 55 na frente, e a
// comparação é feita por DDD + os oito últimos dígitos — o que sobra igual
// quando um escreveu o nono dígito do celular e o outro não.

import type { Deal, State } from "./crm";

/** Só dígitos, com DDI 55 na frente. Devolve "" para o que não é telefone. */
export function normalizarTelefone(bruto: string | null | undefined): string {
  const d = String(bruto ?? "").replace(/\D/g, "");
  if (d.length < 8) return "";
  /* Número com 0 na frente (0 11 98877…) é discagem, não cadastro. */
  const sem0 = d.replace(/^0+/, "");
  if (sem0.length < 8) return "";
  if (sem0.startsWith("55") && sem0.length >= 12) return sem0;
  return `55${sem0}`;
}

/**
 * A chave de comparação: DDD + os OITO últimos dígitos.
 *
 * É assim porque "(11) 8877-6655" e "(11) 98877-6655" são o mesmo telefone
 * antes e depois do nono dígito, e o CRM tem cadastro dos dois tempos —
 * comparar o número inteiro acharia duas pessoas onde há uma.
 *
 * O preço disso é um empate possível entre um fixo (11 3333-4444) e um celular
 * que repita os mesmos oito dígitos (11 9 3333-4444). É um aviso a mais numa
 * combinação rara, contra um card duplicado numa combinação comum.
 */
export const chaveDoTelefone = (bruto: string | null | undefined) => {
  const n = normalizarTelefone(bruto);
  if (!n) return "";
  const nacional = n.slice(2);
  if (nacional.length === 10 || nacional.length === 11) return nacional.slice(0, 2) + nacional.slice(-8);
  return nacional;
};

export const mesmoTelefone = (a: string | null | undefined, b: string | null | undefined) => {
  const x = chaveDoTelefone(a);
  return !!x && x === chaveDoTelefone(b);
};

/**
 * Os quatro desfechos de "este telefone já está aqui".
 *
 * A diferença entre eles não é cosmética: cadastrar de novo um lead que está
 * vivo no pipeline cria dois cards para a mesma pessoa, e a equipe liga duas
 * vezes para quem já disse não. Já um cliente que volta é lead legítimo.
 *
 *   vivo      card em andamento, de quem for  -> não cadastra, abre o que existe
 *   cliente   card em WIN (já comprou)        -> avisa e deixa cadastrar
 *   perdido   card em LOSS                    -> avisa e deixa cadastrar
 *   lixeira   excluído                        -> oferece restaurar
 */
export type Duplicado = {
  caso: "vivo" | "cliente" | "perdido" | "lixeira";
  deal: Deal;
  nome: string;
  responsavel: string;
  /** `true` quando o cadastro não deve seguir. */
  bloqueia: boolean;
  mensagem: string;
};

const ETAPA = {
  conversation: "em conversa", booking: "em agendamento", scheduled: "com call marcada",
  followup: "em follow-up", won: "ganho", lost: "perdido",
} as Record<string, string>;

/**
 * Procura o telefone no documento. Devolve o caso mais grave encontrado, que é
 * a ordem em que estão listados: um lead vivo manda mais que um na lixeira.
 *
 * `ignorarDealId` existe para a EDIÇÃO: um lead sempre tem o próprio telefone.
 */
export function telefoneJaCadastrado(
  state: State | null | undefined,
  telefone: string,
  ignorarDealId?: string,
): Duplicado | null {
  const chave = chaveDoTelefone(telefone);
  if (!chave || !state) return null;

  const contatos = (state.contacts || []).filter((c) => chaveDoTelefone(c.phone) === chave);
  const ids = new Set(contatos.map((c) => c.id));
  const nomeDoContato = (contactId: string) => (state.contacts || []).find((c) => c.id === contactId)?.name || "Lead";
  const nomeDoDono = (id: string) => (state.members || []).find((m) => m.id === id)?.name || "alguém da equipe";

  const candidatos = (state.deals || []).filter((d) => ids.has(d.contactId) && d.id !== ignorarDealId);
  const vivo = candidatos.find((d) => !["won", "lost"].includes(d.stage));
  if (vivo) {
    return {
      caso: "vivo", deal: vivo, nome: nomeDoContato(vivo.contactId), responsavel: nomeDoDono(vivo.ownerId),
      bloqueia: true,
      mensagem: `${nomeDoContato(vivo.contactId)} já está no pipeline (${ETAPA[vivo.stage] || vivo.stage}), com ${nomeDoDono(vivo.ownerId)}. Abra o card que existe em vez de criar outro.`,
    };
  }
  const ganho = candidatos.find((d) => d.stage === "won");
  if (ganho) {
    return {
      caso: "cliente", deal: ganho, nome: nomeDoContato(ganho.contactId), responsavel: nomeDoDono(ganho.ownerId),
      bloqueia: false,
      mensagem: `${nomeDoContato(ganho.contactId)} já comprou (card em WIN, com ${nomeDoDono(ganho.ownerId)}). Se for uma oportunidade nova, pode cadastrar.`,
    };
  }
  const perdido = candidatos.find((d) => d.stage === "lost");
  if (perdido) {
    return {
      caso: "perdido", deal: perdido, nome: nomeDoContato(perdido.contactId), responsavel: nomeDoDono(perdido.ownerId),
      bloqueia: false,
      mensagem: `Este telefone já foi trabalhado e marcado como perdido${perdido.lossReason ? ` (${perdido.lossReason})` : ""}. Pode cadastrar de novo se o momento mudou.`,
    };
  }

  const naLixeira = (state.lixeira || []).find((d) => {
    const c = (state.contacts || []).find((x) => x.id === d.contactId);
    return chaveDoTelefone(c?.phone) === chave;
  });
  if (naLixeira) {
    return {
      caso: "lixeira", deal: naLixeira, nome: nomeDoContato(naLixeira.contactId), responsavel: nomeDoDono(naLixeira.ownerId),
      bloqueia: false,
      mensagem: `${nomeDoContato(naLixeira.contactId)} foi excluído e está na lixeira. Restaurar o card preserva o histórico; cadastrar de novo começa do zero.`,
    };
  }
  return null;
}
