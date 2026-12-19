import {ingestEvent} from './inbound';
import {upgradeState} from './operations';
import {normalizeInstagramWebhook} from './instagram-webhook';
import type {InstagramBinding} from './instagram-webhook';
import type {State} from './crm';

/**
 * A chave fica em Administração e nasce desligada.
 *
 * Desligada, o relay continua recebendo e entregando normalmente — o que para
 * é a gravação: nenhuma DM nova entra no documento do CRM. As conversas já
 * guardadas ficam onde estão, e religar volta a gravar da próxima mensagem em
 * diante (o que passou enquanto estava desligada não volta).
 */
export async function ingestInstagramWebhook(input:State,body:unknown,bindings:InstagramBinding[],now=Date.now()){
  const {events,ignored}=await normalizeInstagramWebhook(body,bindings,now);
  let state=upgradeState(input,input.ownerId||input.members[0].id),accepted=0,duplicates=0;
  if(!state.settings.instagramDms)return{state,accepted:0,duplicates:0,ignored:ignored+events.length,desligado:true};
  for(const event of events){
    const result=ingestEvent(state,event);state=result.state;
    if(result.duplicate){duplicates++;continue;}
    accepted++;
    const key=`${event.project}::Instagram`,binding=bindings.find(b=>b.accountId===event.instagramAccountId)!;
    const previous=state.integrations[key];
    state.integrations[key]={...previous,account:binding.username||previous?.account||'',notes:previous?.notes||'',project:event.project,channel:'Instagram',instagramAccountId:binding.accountId,lastWebhookAt:new Date(now).toISOString()};
  }
  return {state,accepted,duplicates,ignored,desligado:false};
}
