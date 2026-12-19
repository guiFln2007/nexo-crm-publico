// Troca "Contato Instagram · 123456" pelo @ de verdade.
//
// O webhook entrega um IGSID (número por conversa), não o @. Sem token não há
// como perguntar quem é, então o contato nasce com esse nome provisório. No
// instante em que o token entra no cofre, esta rotina varre os provisórios e
// resolve um por um.
//
// Roda junto com o cron de 15 minutos. Em lote pequeno de propósito: a Graph
// limita chamada por hora, e nome de contato não é urgente a ponto de gastar a
// cota inteira de uma vez.
import type { Contact, State } from "../crm";
import { credencial, nomeDoContato, perfil, type Perfil } from "./instagram-api";

export const POR_RODADA = 25;

/** O nome provisório tem este formato, e é só ele que pode ser sobrescrito. */
export const PROVISORIO = /^Contato Instagram · \d+$/;

/** O IGSID guardado no contato é `<conta>:<igsid>`; o que a Graph quer é a segunda parte. */
export function igsidDo(contato: Contact): string | null {
  const bruto = contato.externalIds?.Instagram;
  if (!bruto) return null;
  const parte = bruto.includes(":") ? bruto.split(":").pop() : bruto;
  return parte && /^\d+$/.test(parte) ? parte : null;
}

export function pendentes(state: State): Contact[] {
  return state.contacts.filter((c) => PROVISORIO.test(c.name || "") && igsidDo(c));
}

export type Resultado = {
  pendentes: number; resolvidos: number; falharam: number;
  pulado?: string;
};

/**
 * Resolve o que der e devolve o estado alterado. Não grava: quem chama decide,
 * porque o documento é compartilhado e a gravação usa revisão otimista.
 *
 * `buscar` entra por parâmetro para o teste poder trocar a Graph por uma
 * resposta de mentira.
 */
export async function resolverNomes(
  state: State,
  limite = POR_RODADA,
  buscar: (igsid: string) => Promise<Perfil | { erro: string }> = perfil,
): Promise<{ state: State; resultado: Resultado }> {
  const fila = pendentes(state);
  if (!fila.length) return { state, resultado: { pendentes: 0, resolvidos: 0, falharam: 0 } };

  const c = await credencial();
  if (!c.ok) return { state, resultado: { pendentes: fila.length, resolvidos: 0, falharam: 0, pulado: c.motivo } };

  let resolvidos = 0, falharam = 0;
  for (const contato of fila.slice(0, limite)) {
    const igsid = igsidDo(contato);
    if (!igsid) continue;
    const p = await buscar(igsid);
    if ("erro" in p) { falharam++; continue; }
    const nome = nomeDoContato(p);
    // Se a Graph não soube o @ nem o nome, o provisório continua: trocar por
    // outro provisório só gastaria chamada de novo na próxima rodada.
    if (PROVISORIO.test(nome)) { falharam++; continue; }
    contato.name = nome;
    if (p.username) contato.instagram = `@${p.username}`;
    resolvidos++;
  }

  return { state, resultado: { pendentes: fila.length, resolvidos, falharam } };
}
