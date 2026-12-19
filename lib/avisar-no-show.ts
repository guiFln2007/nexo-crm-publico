// O aviso de no-show, no aparelho do SDR.
//
// Quem precisa agir é o SDR: foi ele quem marcou a call, e é ele quem vai
// remarcar. O closer já sabe — foi ele que apertou o botão, na maioria dos
// casos.
//
// Por que PUSH e não e-mail: o SDR está no WhatsApp com o lead agora, e o que
// resolve é um toque no aparelho dizendo quem faltou e a que horas. E-mail de
// call existe para o closer LER ANTES da conversa; aqui a conversa não
// aconteceu.
//
// Fica fora do comando porque `mutateState` é uma função pura — ela não fala
// com o D1 nem com o serviço de push. O lugar é o mesmo do aviso de call: a
// rota, DEPOIS de o documento estar salvo. Lead marcado como no-show cujo
// aviso falhou é um aviso perdido; aviso entregue de um no-show que não foi
// gravado é o SDR correndo atrás de nada.
import { avisarPessoa, pushConfigurado } from "./push";
import { avisoDoNoShow } from "./no-show";
import { contactOf, type Deal, type State } from "./crm";

export type ResultadoDoAvisoDeNoShow = {
  enviado: boolean;
  /** Por que não saiu, quando não saiu. Entra no retorno da rota, não em log. */
  motivo?: string;
};

/**
 * Qual lead acabou de ser marcado como no-show.
 *
 * Compara os dois estados em vez de confiar no payload do comando: o payload
 * diz o que foi PEDIDO, e o que interessa é o que foi GRAVADO. Mesmo
 * princípio do `callQueMudou`.
 */
export function noShowQueEntrou(antes: State, depois: State): Deal | null {
  for (const d of depois.deals) {
    if (!d.noShow) continue;
    const velho = antes.deals.find((x) => x.id === d.id);
    if (!velho?.noShow) return d;
  }
  return null;
}

/**
 * Manda o aviso para o SDR do lead.
 *
 * Nunca para quem marcou: se o SDR é a própria pessoa que apertou o botão, o
 * push seria um aviso sobre o que ela acabou de fazer.
 */
export async function avisarNoShow(opcoes: {
  state: State;
  deal: Deal;
}): Promise<ResultadoDoAvisoDeNoShow> {
  const { state, deal } = opcoes;
  const registro = deal.noShow;
  if (!registro) return { enviado: false, motivo: "o lead não está marcado como no-show" };
  if (!pushConfigurado()) return { enviado: false, motivo: "push não configurado" };

  const sdr = state.members.find((m) => m.id === deal.sdrId);
  if (!sdr) return { enviado: false, motivo: "o lead não tem SDR" };
  if (!sdr.email) return { enviado: false, motivo: "o SDR não tem e-mail no cadastro" };
  if (sdr.id === registro.porId) return { enviado: false, motivo: "quem marcou é o próprio SDR" };

  const nomeDoLead = contactOf(state, deal).name;
  const { titulo, texto } = avisoDoNoShow(nomeDoLead, registro.inicioDaCall, state.settings.timezone);
  try {
    /* `/?lead=<id>` é o atalho que abre a ficha direto, o mesmo que o e-mail da
       call usa: o toque no aviso tem de cair no lead a remarcar, e não na tela
       inicial do CRM. */
    const r = await avisarPessoa(sdr.email, {
      titulo, texto, url: `/?lead=${deal.id}`,
      /* A tag junta avisos do MESMO lead num só no aparelho. Dois no-shows de
         leads diferentes continuam sendo dois avisos. */
      tag: `nexo-no-show-${deal.id}`,
    });
    return r.enviados > 0
      ? { enviado: true }
      : { enviado: false, motivo: "nenhum aparelho assinado para o SDR" };
  } catch (e) {
    return { enviado: false, motivo: e instanceof Error ? e.message : "falha ao avisar" };
  }
}
