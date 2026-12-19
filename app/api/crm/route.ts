import {context,json,verifyOrigin,save,failure,revisionOf} from '@/lib/server';
import {visibleState,assert} from '@/lib/crm';
import {mutateState} from '@/lib/commands';
import {avisarCallDoCloser,callQueMudou,pecasDaCall} from '@/lib/avisar-call';
import {abrirAgendaDeCloserNovo} from '@/lib/agenda-padrao';
import {avisarNoShow,noShowQueEntrou} from '@/lib/avisar-no-show';
import {avisarVendaManual,vendaManualQueEntrou} from '@/lib/avisar-venda-manual';
import {apagarRespostasDoLead} from '@/lib/formularios-respostas';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{
  // `rev` só vem da busca automática. Igual à do banco, nada mudou e a resposta
  // é uma linha em vez do documento inteiro. A primeira carga nunca manda rev.
  const rev=Number(new URL(request.url).searchParams.get('rev'));
  if(Number.isFinite(rev)&&rev>0){const atual=await revisionOf(request);if(atual!==null&&atual===rev)return json({revision:atual,semMudanca:true});}
  const c=await context(request);return json({state:visibleState(c.state,c.actor),actor:c.actor,revision:c.revision,demo:c.demo,verComo:c.verComo});
}catch(e){return failure(e);}}
export async function POST(request:Request){try{verifyOrigin(request);const raw=await request.text();assert(raw.length<60000,'Solicitação muito grande.');const command=JSON.parse(raw);assert(!['attachment.add','learning.lesson.file','success.file'].includes(command.type),'Use o envio de arquivos para anexar.');const c=await context(request);if(command.type!=='automation.run')assert(command.revision===c.revision,'CONFLICT');const state=mutateState(c.state,command,c.actor,c.demo);if(JSON.stringify(state)===JSON.stringify(c.state))return json({state:visibleState(state,c.actor),actor:c.actor,revision:c.revision,demo:c.demo,verComo:c.verComo});const resposta=await save(c,state);
  /* Apagar de vez leva junto as respostas de formulário do lead: são dado
     pessoal, e sem o lead elas não aparecem em tela nenhuma. */
  if(command.type==='lead.apagar'&&typeof command.payload?.dealId==='string'&&!state.deals.some(d=>d.id===command.payload.dealId)){
    try{await apagarRespostasDoLead(command.payload.dealId);}catch{/* o lead já saiu */}
  }
  /* Closer novo nasce com a agenda ABERTA — 24h nos sete dias, para o SDR
     poder marcar desde o primeiro momento. Aqui o caso é a PROMOÇÃO: quem era
     SDR e virou closer não passa pelo formulário da Equipe nem pelo
     liberar-acesso, e apareceria para o SDR com a grade vazia. Depois do save
     e sem derrubar a gravação, pelo mesmo motivo do aviso de call: a pessoa
     já está salva, e a agenda se abre na mão se isto falhar. */
  if(command.type==='member.save'){
    try{await abrirAgendaDeCloserNovo(c.state.members,state.members,new Date().toISOString());}
    catch{/* a pessoa já está salva */}
  }
  /* O aviso de NO-SHOW, pelo mesmo princípio do aviso de call: depois do
     save, sem derrubar o comando. Quem precisa agir é o SDR — foi ele quem
     marcou a call e é ele quem vai remarcar. */
  if(command.type==='call.noshow'){
    const lead=noShowQueEntrou(c.state,state);
    if(lead){
      try{(resposta as Record<string,unknown>).avisoDoNoShow=await avisarNoShow({state,deal:lead});}
      catch{/* o no-show já está gravado */}
    }
  }
  /* Venda feita na mão (Adicionar venda, ou WIN com valor): push para o dono
     e para o closer do card. A de plataforma avisa pelo upsertSale. */
  if(command.type==='venda.registrar'||command.type==='call.resultado'){
    const venda=vendaManualQueEntrou(c.state,state);
    if(venda){
      try{(resposta as Record<string,unknown>).avisoDaVenda=await avisarVendaManual(state,venda);}
      catch{/* a venda já está gravada */}
    }
  }
  /* O aviso de call sai DEPOIS de o documento estar salvo, e nunca antes:
     closer avisado de uma call que não foi gravada é pior do que call gravada
     sem aviso. Falha aqui não derruba o agendamento — o retorno diz se o
     e-mail saiu, ficou pendente (sem chave do Resend) ou falhou. */
  const mudanca=callQueMudou(c.state,state);
  if(mudanca){
    try{
      const pecas=pecasDaCall(state,mudanca.meetingId);
      if(pecas)(resposta as Record<string,unknown>).avisoDaCall=await avisarCallDoCloser({
        state,...pecas,tipo:mudanca.tipo,auth:c.auth,
        // O calendário só substitui o convite anterior se a sequência subir.
        sequencia:mudanca.tipo==='marcada'?0:Date.now()%100000,
      });
    }catch{/* o agendamento já está salvo */}
  }
  return json(resposta);}catch(e){return failure(e);}}
