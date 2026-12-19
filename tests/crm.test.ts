import test from 'node:test';
import assert from 'node:assert/strict';
/* Quantas origens de funil nascem com a operação. Sobe quando entra origem
   nova em `lib/operations.ts`; o número cru em dois testes dava a impressão de
   ser coincidência. */
const ORIGENS_PADRAO=13;
import {businessDay,periodRange,rotuloPeriodo,withinPeriod,periodBuckets} from '../lib/period';

test('período inclui o dia inteiro em Brasília, inclusive milissegundos finais',()=>{
 const filter={period:'custom',from:'2026-11-01',to:'2026-11-11'};
 assert.equal(withinPeriod('2026-11-01T02:59:59.999Z',filter),false);
 assert.equal(withinPeriod('2026-11-01T03:00:00Z',filter),true);
 assert.equal(withinPeriod('2026-11-12T02:59:59.999Z',filter),true);
 assert.equal(withinPeriod('2026-11-12T03:00:00Z',filter),false);
 assert.equal(withinPeriod('2026-11-11T23:59:59.999-03:00',filter),true);
 assert.equal(withinPeriod('invalid',filter),false);
});
test('atalhos mostram exatamente os dias filtrados e atravessam a virada do ano',()=>{
 const now=new Date('2026-01-02T01:00:00Z'),filter={period:'7',from:'',to:''};
 assert.equal(businessDay(now),'2026-01-01');
 assert.deepEqual(periodRange(filter,now),{from:'2025-12-26',to:'2026-01-01'});
 assert.equal(withinPeriod('2025-12-26T03:00:00Z',filter,now),true);
 assert.equal(withinPeriod('2026-01-02T03:00:00Z',filter,now),false);
 assert.equal(withinPeriod('2001-01-01T03:00:00Z',{period:'all',from:'',to:''}),true);
});
test('gráfico respeita dia único e intervalos longos sem perder as extremidades',()=>{
 assert.deepEqual(periodBuckets({period:'custom',from:'2026-11-11',to:'2026-11-11'},''),[{from:'2026-11-11',to:'2026-11-11',label:'11/11'}]);
 const buckets=periodBuckets({period:'custom',from:'2025-12-20',to:'2026-04-02'},'');
 assert.equal(buckets.length,5);
 assert.deepEqual(buckets[0],{from:'2025-12-20',to:'2025-12-31',label:'12/25'});
 assert.deepEqual(buckets.at(-1),{from:'2026-04-01',to:'2026-04-02',label:'04/26'});
});
import {emptyState,demoState,estimate,visibleState,saleStatus} from '../lib/crm';
import type {Actor,State} from '../lib/crm';
import {upgradeState,experimentStats} from '../lib/operations';
import {mutateState} from '../lib/commands';
const user={userId:'owner',displayName:'Caio',email:'owner@example.com'};
const actor:Actor={id:'owner',isOwner:true,projects:['Meu projeto'],name:'Caio',role:'Administrador',allLeads:true,finance:true,export:true};
const apply=(s:State,type:string,payload:Record<string,unknown>,a=actor)=>mutateState(s,{type,payload:{...payload,...(type==='lead.move'&&['won','lost'].includes(String(payload.stage))?{reason:'Motivo de teste registrado'}:{})}},a,false);
function lead(){return apply(emptyState(user),'lead.save',{name:'Lead real',value:100000,phone:'11999998888',email:'lead@example.com',ownerId:'owner',source:'Instagram'});}
const future=(days:number,hour=10)=>{const d=new Date();d.setDate(d.getDate()+days);return d.toISOString().slice(0,10)+`T${String(hour).padStart(2,'0')}:00:00-03:00`;};
test('cadastro cria lead, histórico e tarefa automática sem modificar o estado original',()=>{const before=emptyState(user),after=apply(before,'lead.save',{name:'Maria',value:100000});assert.equal(before.deals.length,0);assert.equal(after.deals.length,1);assert.equal(after.tasks.length,1);assert.ok(after.deals[0].history.length);});
test('contato que a pessoa já vê é reaproveitado sem pedir a caixinha',()=>{let s=lead();s=apply(s,'lead.save',{name:'Outra oportunidade',phone:'(11) 99999-8888',value:50000});assert.equal(s.contacts.length,1);assert.equal(s.deals.length,2);assert.equal(s.deals[0].contactId,s.deals[1].contactId);});
test('LOSS exige motivo e data opcional de FUP precisa ser futura',()=>{const s=lead(),dealId=s.deals[0].id;assert.throws(()=>apply(s,'lead.move',{dealId,stage:'lost'}),/motivo/);assert.throws(()=>apply(s,'lead.move',{dealId,stage:'followup',followupAt:'2000-01-01'}),/futura/);const lost=apply(s,'lead.move',{dealId,stage:'lost',lossReason:'Preço'});assert.equal(lost.deals[0].lossReason,'Preço');const fup=apply(s,'lead.move',{dealId,stage:'followup',followupAt:future(2)});assert.equal(fup.tasks.length,s.tasks.length+1);});
test('agenda bloqueia conflito, aceita qualquer hora e avança o funil',()=>{let s=lead();const dealId=s.deals[0].id;s=apply(s,'meeting.save',{dealId,start:future(2),ownerId:'owner',duration:45});assert.equal(s.deals[0].stage,'scheduled');assert.throws(()=>apply(s,'meeting.save',{dealId,start:future(2),ownerId:'owner',duration:30}),/já tem/);
/* O expediente do workspace deixou de limitar o agendamento em 20/11: call às
   23h é decisão de quem atende, e quem diz quando atende é a disponibilidade
   do closer. Antes isto recusava com "fora do expediente". */
s=apply(s,'meeting.save',{dealId,start:future(3,23),ownerId:'owner',duration:30});assert.equal(s.meetings.length,2);
/* Cancelar UMA call não volta o lead: ele ainda tem a outra marcada. O funil
   só recua quando não resta nenhuma. */
s=apply(s,'meeting.status',{id:s.meetings.find(m=>m.duration===45)!.id,status:'Cancelada'});assert.equal(s.deals[0].stage,'scheduled');
s=apply(s,'meeting.status',{id:s.meetings.find(m=>m.duration===30)!.id,status:'Cancelada'});assert.equal(s.deals[0].stage,'booking');});
test('WIN gera pendência, preserva taxa histórica e suporta recebimentos parciais',()=>{let s=lead();s=apply(s,'fee.save',{platform:'Minha plataforma',method:'Pix',percent:2,fixed:100,effectiveAt:'2020-01-01'});const feeId=s.fees[0].id,dealId=s.deals[0].id;s=apply(s,'lead.move',{dealId,stage:'won',gross:100000,discount:10000,method:'Pix',feeId,installments:1,due:future(2).slice(0,10)});const sale=s.sales[0];assert.equal(sale.amount,90000);assert.equal(sale.estimatedFee,1900);assert.equal(sale.estimatedNet,88100);assert.equal(saleStatus(sale),'Pendente');assert.equal(sale.receipts.length,0);s=apply(s,'fee.save',{...s.fees[0],percent:5});assert.equal(s.sales[0].feeSnapshot?.percent,2);assert.equal(s.sales[0].estimatedFee,1900);s=apply(s,'sale.receive',{id:sale.id,gross:45000,fee:950,at:new Date().toISOString()});assert.equal(saleStatus(s.sales[0]),'Parcial');assert.throws(()=>apply(s,'sale.receive',{id:sale.id,gross:50000,fee:0,at:new Date().toISOString()}),/ultrapassa/);s=apply(s,'sale.receive',{id:sale.id,gross:45000,fee:950,at:new Date().toISOString()});assert.equal(saleStatus(s.sales[0]),'Pago');assert.equal(s.sales[0].receipts.reduce((n,r)=>n+r.net,0),88100);});
test('reabrir e ganhar novamente não duplica a venda ativa',()=>{let s=lead();const dealId=s.deals[0].id;s=apply(s,'lead.move',{dealId,stage:'won',gross:100000,method:'Pix',due:future(2).slice(0,10)});s=apply(s,'lead.move',{dealId,stage:'conversation'});s=apply(s,'lead.move',{dealId,stage:'won'});assert.equal(s.sales.length,1);});
test('perfis não autorizados não editam taxas nem veem financeiro ou leads alheios',()=>{const s=upgradeState(demoState(user),user.userId),sdr:Actor={id:'ana',isOwner:false,projects:['Mentoria Scale'],name:'Ana',role:'SDR',allLeads:false,finance:false,export:false};assert.throws(()=>apply(s,'fee.save',{},sdr),/proprietário/);assert.throws(()=>apply(s,'sale.receive',{},sdr),/financeiro/);const visible=visibleState(s,sdr);assert.equal(visible.sales.length,0);assert.equal(visible.fees.length,0);assert.ok(visible.deals.every(d=>d.ownerId==='ana'||d.sdrId==='ana'||d.closerId==='ana'));});
test('nenhuma mensagem real é enviada sem integração',()=>{const s=lead(),dealId=s.deals[0].id;assert.throws(()=>apply(s,'message.send',{dealId,text:'Olá'}),/Conecte/);const draft=apply(s,'message.send',{dealId,text:'Olá',draft:true});assert.equal(draft.messages[0].status,'draft');});
test('automações por prazo não duplicam tarefas em execuções consecutivas',()=>{let s=lead();s.deals[0].updatedAt='2020-01-01T10:00:00Z';s=apply(s,'automation.run',{});const n=s.tasks.length;s=apply(s,'automation.run',{});assert.equal(s.tasks.length,n);});
test('dinheiro usa centavos, rejeita negativos e taxas acima de 100%',()=>{const s=lead();assert.throws(()=>apply(s,'fee.save',{platform:'X',method:'Pix',percent:80,anticipation:30,effectiveAt:'2020-01-01'}),/100%/);assert.throws(()=>apply(s,'lead.save',{name:'Inválido',value:-1}),/inválido/);assert.deepEqual(estimate(999,null),{fee:0,net:999});});
import {ingestEvent} from '../lib/inbound';
test('mensagens recebidas criam lead uma vez, atualizam conversa e ignoram retransmissão',()=>{const start=emptyState(user),event={eventId:'event-1',channel:'Instagram' as const,externalContactId:'ig-person-123',name:'Joana',message:'Quero saber mais'};const first=ingestEvent(start,event);assert.equal(first.state.deals.length,0,'DM do Instagram não abre oportunidade');assert.equal(first.state.dms?.length,1);assert.equal(first.state.dms![0].mensagens.length,1);const repeat=ingestEvent(first.state,event);assert.equal(repeat.duplicate,true);assert.equal(repeat.state.dms![0].mensagens.length,1);const second=ingestEvent(first.state,{...event,eventId:'event-2',message:'Podemos marcar uma call?'});assert.equal(second.state.deals.length,0);assert.equal(second.state.dms![0].mensagens.length,2,'as duas mensagens na mesma conversa');});
test('mensagem após encerramento mantém contato e cria nova oportunidade',()=>{const event={eventId:'event-1',channel:'WhatsApp' as const,externalContactId:'5511999998888',name:'Joana',message:'Olá'};let s=ingestEvent(emptyState(user),event).state;s=apply(s,'lead.move',{dealId:s.deals[0].id,stage:'lost',lossReason:'Preço'});const next=ingestEvent(s,{...event,eventId:'event-2'});assert.equal(next.state.contacts.length,1);assert.equal(next.state.deals.length,2);assert.equal(next.state.deals[0].stage,'conversation');});
const limited:Actor={id:'ana',name:'Ana',role:'Administrador',isOwner:false,projects:['Mentoria Scale'],allLeads:true,finance:true,export:true};
test('cargo de administrador nunca ultrapassa as operações explicitamente liberadas',()=>{
 const s=upgradeState(demoState(user),'owner'),v=visibleState(s,limited),other=s.deals.find(d=>d.project!=='Mentoria Scale')!;
 assert.deepEqual(v.projects,['Mentoria Scale']);assert.deepEqual(Object.keys(v.projectDetails),v.projects);
 assert.ok(v.deals.length>0&&v.deals.every(d=>d.project==='Mentoria Scale'));
 assert.ok(v.contacts.every(c=>c.project==='Mentoria Scale'));
 for(const rows of [v.fees,v.rules,v.funnels,v.experiments,v.feedback,v.tasks])assert.ok(rows.every(r=>r.project==='Mentoria Scale'));
 assert.ok(v.messages.every(m=>v.deals.some(d=>d.id===m.dealId)));assert.ok(v.sales.every(m=>v.deals.some(d=>d.id===m.dealId)));
 assert.equal(v.audit.length,0);assert.ok(v.members.every(m=>m.projects?.every(p=>p==='Mentoria Scale')));
 assert.throws(()=>apply(s,'lead.note',{dealId:other.id,text:'Acesso indevido'},limited),/permissão/);
 assert.throws(()=>apply(s,'lead.save',{project:other.project,name:'Acesso indevido'},limited),/autorizada/);
 assert.throws(()=>apply(s,'member.save',{...s.members[1],projects:s.projects},limited),/proprietário/);
 assert.throws(()=>apply(s,'project.add',{name:'Nova'},limited),/proprietário/);
});
test('novos projetos pertencem só ao dono até concessão explícita; migração antiga falha fechada',()=>{
 let s=upgradeState(demoState(user),'owner');const before=[...s.members[1].projects!];s=apply(s,'project.add',{name:'Operação privada'});
 assert.deepEqual(s.members[1].projects,before);assert.ok(s.members[0].projects?.includes('Operação privada'));assert.equal(s.funnels.filter(f=>f.project==='Operação privada').length,ORIGENS_PADRAO);
 const old=structuredClone(s);delete old.members[1].projects;const upgraded=upgradeState(old,'owner');assert.deepEqual(upgraded.members[1].projects,[]);assert.equal(visibleState(upgraded,actor).members.length,upgraded.members.length);const revoked=apply(upgraded,'member.save',{...upgraded.members[1],projects:[],active:false});assert.equal(revoked.members[1].active,false);
 assert.throws(()=>apply(s,'member.save',{...s.members[1],projects:['Inexistente']}),/Operação inválida/);
 s=apply(s,'member.save',{...s.members[1],projects:['Operação privada']});assert.deepEqual(s.members[1].projects,['Operação privada']);
});
test('contatos iguais e eventos de canais são isolados por operação',()=>{
 let s=lead();s=apply(s,'project.add',{name:'Outra operação'});s=apply(s,'lead.save',{name:'Lead em outra operação',project:'Outra operação',email:'lead@example.com'});
 assert.equal(s.contacts.length,2);assert.notEqual(s.deals[0].contactId,s.deals[1].contactId);
 const e={eventId:'same',channel:'Instagram' as const,externalContactId:'person',message:'Olá'};
 assert.throws(()=>ingestEvent(s,e),/operação de destino/);s=ingestEvent(s,{...e,project:'Meu projeto'}).state;s=ingestEvent(s,{...e,project:'Outra operação'}).state;
 assert.equal(s.inboundIds?.length,2);
 const foreign=s.funnels.find(f=>f.project==='Outra operação')!;assert.throws(()=>apply(s,'lead.save',{name:'Inválido',project:'Meu projeto',funnelId:foreign.id}),/Funil de origem inválido/);
});
function experiment(s=lead(),kind='SDR'){return apply(s,'experiment.save',{project:'Meu projeto',name:'Vídeo antes da call',kind,hypothesis:'Vídeo aumenta agendamentos',variantA:'Conversa sem vídeo',variantB:'Vídeo do YouTube antes da conversa'});}
test('A/B sorteia novos leads elegíveis uma vez e impede testes simultâneos contaminando o público',()=>{
 let s=experiment();const e=s.experiments[0];s=apply(s,'lead.save',{name:'Novo elegível'});const d=s.deals[0],a=d.experimentAssignments![0];assert.equal(a.experimentId,e.id);assert.equal(a.method,'random');assert.ok(['A','B'].includes(a.variant));
 assert.throws(()=>apply(s,'experiment.assign',{dealId:d.id,experimentId:e.id}),/já participa/);
 assert.throws(()=>experiment(s),/Já existe um teste ativo/);s=apply(s,'experiment.status',{id:e.id,status:'Pausado'});s=apply(s,'lead.save',{name:'Sem teste pausado'});assert.equal(s.deals[0].experimentAssignments?.length||0,0);
 assert.equal(s.deals.find(x=>x.id===d.id)!.experimentAssignments![0].variant,a.variant);
});
test('métricas A/B excluem atribuições manuais e resultados anteriores; abertos continuam na amostra',()=>{
 let s=experiment(),e=s.experiments[0];s=apply(s,'lead.save',{name:'Amostra aleatória'});const d=s.deals[0];d.experimentAssignments![0]={experimentId:e.id,variant:'A',method:'random',at:'2026-01-02T00:00:00Z'};
 s=apply(s,'experiment.assign',{dealId:s.deals[1].id,experimentId:e.id,variant:'B'});
 s.meetings.push({id:'old-call',dealId:d.id,ownerId:'owner',title:'Antiga',createdAt:'2026-01-01T00:00:00Z',start:future(1),duration:30,status:'Agendada',notes:'',link:''});
 let [a,b]=experimentStats(s,e);assert.equal(a.total,1);assert.equal(a.open,1);assert.equal(a.success,0);assert.equal(b.total,0);assert.equal(b.manual,1);
 s.meetings[0].createdAt='2026-01-03T00:00:00Z';[a,b]=experimentStats(s,e);assert.equal(a.success,1);assert.equal(a.rate,1);assert.ok(a.low<1&&a.high<=1);
 s.meetings[0].status='Cancelada';assert.equal(experimentStats(s,e)[0].success,0);
});
test('conclusão de call exige relato do closer e SDR registra ação, material e consciência',()=>{
 let s=lead(),dealId=s.deals[0].id;s=apply(s,'meeting.save',{dealId,start:future(2),ownerId:'owner',duration:30});const meetingId=s.meetings[0].id;
 assert.throws(()=>apply(s,'meeting.status',{id:meetingId,status:'Realizada'}),/pitch/);
 const feedback={dealId,kind:'Closer',meetingId,pitch:'Apresentei o plano de execução',reason:'Precisa alinhar com o sócio',outcome:'followup',awarenessBefore:'Reconhece o problema',awarenessAfter:'Conhece a oferta'};
 s=apply(s,'feedback.save',feedback);assert.equal(s.meetings[0].status,'Realizada');assert.equal(s.feedback[0].pitch,feedback.pitch);assert.equal(s.deals[0].awareness,'Conhece a oferta');
 assert.throws(()=>apply(s,'feedback.save',{...feedback,kind:'SDR',meetingId:undefined}),/ação de qualificação/);
 s=apply(s,'feedback.save',{...feedback,kind:'SDR',meetingId:undefined,action:'Elevei o nível de consciência com vídeo no YouTube',resourceUrl:'https://www.youtube.com/watch?v=example'});assert.equal(s.feedback.length,2);
 const closer={...actor,isOwner:false,role:'Closer' as const,projects:['Meu projeto']};assert.throws(()=>apply(s,'feedback.save',{...feedback,kind:'SDR'},closer),/próprio perfil/);
});
test('motivo de fechamento persiste no histórico e estorno preserva o registro',()=>{
 let s=lead();const dealId=s.deals[0].id;assert.throws(()=>mutateState(s,{type:'lead.move',payload:{dealId,stage:'won'}},actor),/por que fechou/);
 s=mutateState(s,{type:'lead.move',payload:{dealId,stage:'won',reason:'Confiança no diagnóstico apresentado',gross:100000,method:'Pix',due:future(2).slice(0,10)}},actor);
 assert.ok(s.deals[0].history.some(h=>h.text.includes('Confiança no diagnóstico')));
 s=apply(s,'sale.status',{id:s.sales[0].id,status:'Cancelada',note:'Cliente desistiu'});assert.equal(s.sales[0].status,'Cancelada');
});

import {responseMetrics} from '../lib/response-metrics';
test('taxa de resposta ignora notas, rascunhos, outros leads e separa canais',()=>{
 const messages=[
  {id:'1',dealId:'a',channel:'WhatsApp',at:'2026-11-08T10:00:00Z',direction:'in',status:'received',text:'Oi'},
  {id:'2',dealId:'a',channel:'WhatsApp',at:'2026-11-08T10:02:00Z',direction:'out',status:'draft',text:'Rascunho'},
  {id:'3',dealId:'a',channel:'WhatsApp',at:'2026-11-08T10:10:00Z',direction:'out',status:'demo',text:'Olá'},
  {id:'4',dealId:'a',channel:'Instagram',at:'2026-11-08T10:15:00Z',direction:'in',status:'received',text:'Oi'},
  {id:'5',dealId:'a',channel:'Instagram',at:'2026-11-08T10:16:00Z',direction:'note',status:'note',text:'Interna'},
  {id:'6',dealId:'b',channel:'WhatsApp',at:'2026-11-08T10:20:00Z',direction:'in',status:'received',text:'Outro lead'},
 ] as import('../lib/crm').Message[];
 assert.deepEqual(responseMetrics(messages,new Set(['a'])),{total:2,answered:1,rate:50,medianMinutes:10});
 assert.deepEqual(responseMetrics([],new Set()),{total:0,answered:0,rate:null,medianMinutes:null});
});

import {projectFinancials} from '../lib/project-financials';
test('gráficos por projeto reconciliam receita e caixa sem confundir datas de venda e recebimento',()=>{
 const s=demoState(user),a=s.sales[0],b=s.sales[1];
 const deals=[{...s.deals.find(d=>d.id===a.dealId)!,project:'Projeto A'},{...s.deals.find(d=>d.id===b.dealId)!,project:'Projeto B'}];
 const receipts=[{id:'r',gross:5000,fee:100,net:4900,at:'2026-11-08T12:00:00Z',note:''},{id:'old',gross:1000,fee:20,net:980,at:'2026-10-01T12:00:00Z',note:''}];
 const sales=[{...a,amount:10000,createdAt:'2026-10-01T12:00:00Z',receipts},{...b,amount:20000,createdAt:'2026-11-08T12:00:00Z',receipts:[{...receipts[0],net:4700}]},{...b,id:'cancelled',status:'Cancelada' as const,receipts}];
 assert.deepEqual(projectFinancials(['Projeto A','Projeto B'],deals,sales,at=>at.startsWith('2026-11-08')),[{name:'Projeto A',revenue:0,net:4900},{name:'Projeto B',revenue:20000,net:4700}]);
 assert.deepEqual(projectFinancials(['Projeto A'],deals,sales,()=>true),[{name:'Projeto A',revenue:10000,net:5880}]);
 assert.deepEqual(projectFinancials(['Projeto A'],deals,[],()=>true),[{name:'Projeto A',revenue:0,net:0}]);
});

import {acquisitionMetrics} from '../lib/acquisition';
import {eligibleRecipients} from '../lib/task-assignment';
function taskWorkspace(){let s=upgradeState(emptyState(user),'owner');for(const [id,name,role] of [['sdr1','Ana','SDR'],['sdr2','Bia','SDR'],['sdr3','Caio SDR','SDR'],['partner','Sócio','Gestor']] as const)s.members.push({id,name,email:id+'@example.com',role,projects:['Meu projeto'],active:true,allLeads:false,finance:false,export:false});return s;}
const asMember=(s:State,id:string):Actor=>({...s.members.find(m=>m.id===id)!,projects:s.members.find(m=>m.id===id)!.projects||[],isOwner:false});
const taskPayload={project:'Meu projeto',title:'Qualificar os leads da semana',description:'Revisar contexto e registrar a próxima ação.',due:'2030-01-01T15:00:00Z',priority:'Alta'};
test('envio para três pessoas cria tarefas independentes e deduplica destinatários',()=>{const original=taskWorkspace();let s=apply(original,'task.save',{...taskPayload,ownerIds:['sdr1','sdr2','sdr3','sdr1']});assert.equal(original.tasks.length,0);assert.equal(s.tasks.length,3);assert.equal(new Set(s.tasks.map(t=>t.id)).size,3);assert.equal(new Set(s.tasks.map(t=>t.batchId)).size,1);assert.ok(s.tasks.every(t=>t.batchId&&t.description===taskPayload.description&&!t.done));const one=s.tasks.find(t=>t.ownerId==='sdr1')!;s=apply(s,'task.toggle',{id:one.id,done:true},asMember(s,'sdr1'));assert.equal(s.tasks.filter(t=>t.done).length,1);assert.ok(s.tasks.find(t=>t.id===one.id)?.completedAt);s=apply(s,'task.toggle',{id:one.id,done:false},asMember(s,'sdr1'));assert.equal(s.tasks.find(t=>t.id===one.id)?.completedAt,undefined);});
test('somente destinatário conclui, e só o dono acompanha a tarefa dos outros',()=>{const s=apply(taskWorkspace(),'task.save',{...taskPayload,ownerIds:['sdr1']});const id=s.tasks[0].id;for(const a of [actor,asMember(s,'partner'),asMember(s,'sdr2')])assert.throws(()=>apply(s,'task.toggle',{id,done:true},a),/Somente o responsável/);assert.equal(visibleState(s,actor).tasks.length,1);
// O sócio tem cargo de Administrador e deixou de ver a tarefa alheia em
// 20/11: desde a regra de "cada um só vê o que é seu", cargo não abre nada —
// tarefa é de quem ela é.
assert.equal(visibleState(s,asMember(s,'partner')).tasks.length,0);assert.equal(visibleState(s,asMember(s,'sdr1')).tasks.length,1);assert.equal(visibleState(s,asMember(s,'sdr2')).tasks.length,0);});
test('envio valida todo o lote, acesso ao lead e operação, sem concessões implícitas',()=>{let s=taskWorkspace();s=apply(s,'project.add',{name:'Privada'});s.members.push({...s.members[1],id:'foreign',email:'foreign@example.com',projects:['Privada']});s.members[2].active=false;for(const owners of [[],['sdr1','unknown'],['sdr1','foreign'],['sdr1','sdr2']])assert.throws(()=>apply(s,'task.save',{...taskPayload,ownerIds:owners}));assert.equal(s.tasks.length,0);assert.throws(()=>apply(s,'task.save',{...taskPayload,ownerIds:['sdr3']},asMember(s,'sdr1')),/gestão/);s=apply(s,'lead.save',{name:'Lead exclusivo',project:'Meu projeto'});const d=s.deals[0];assert.throws(()=>apply(s,'task.save',{...taskPayload,dealId:d.id,ownerIds:['sdr1']}),/acesso a este lead/);/* O sócio saiu da lista em 20/11: tarefa num lead só pode ir para quem
   enxerga aquele lead, e cargo de Administrador deixou de abrir isso. */
assert.deepEqual(eligibleRecipients(s,'Meu projeto',actor,d).map(m=>m.id).sort(),['owner']);d.sdrId='sdr1';assert.ok(eligibleRecipients(s,'Meu projeto',actor,d).some(m=>m.id==='sdr1'));assert.throws(()=>apply(s,'task.save',{...taskPayload,project:'Privada',dealId:d.id,ownerIds:['owner']}),/outra operação/);const saved=apply(s,'task.save',{...taskPayload,dealId:d.id,ownerIds:['sdr1']});assert.equal(visibleState(saved,asMember(saved,'sdr1')).tasks.length,1);assert.equal(visibleState(saved,asMember(saved,'sdr3')).tasks.length,0);});
test('edição individual preserva SLA, não modifica irmãs e não troca operação',()=>{let s=apply(taskWorkspace(),'task.save',{...taskPayload,ownerIds:['sdr1','sdr2']});const t=s.tasks[0];t.automationKey='auto-key';t.slaNotified={rule:t.due};s=apply(s,'task.save',{...t,ownerIds:[t.ownerId],title:'Atualização individual'});assert.equal(s.tasks.filter(t=>t.title==='Atualização individual').length,1);assert.equal(s.tasks[0].automationKey,'auto-key');assert.ok(s.tasks[0].slaNotified);assert.throws(()=>apply(s,'task.save',{...s.tasks[0],ownerIds:['sdr1','sdr2']}),/individual/);assert.throws(()=>apply(s,'task.save',{...taskPayload,id:'missing',ownerIds:['sdr1']}),/não encontrada/);s=apply(s,'project.add',{name:'Outra'});assert.throws(()=>apply(s,'task.save',{...s.tasks[0],project:'Outra',ownerIds:['owner']}),/não pode ser alterada/);});
test('equipes mantêm isolamento e revogar operação remove pessoa do grupo',()=>{let s=taskWorkspace();s=apply(s,'team.save',{project:'Meu projeto',name:'SDRs de entrada',memberIds:['sdr1','sdr2','sdr1']});assert.equal(s.teams[0].memberIds.length,2);assert.throws(()=>apply(s,'team.save',{...s.teams[0],id:undefined,name:'SDRs DE ENTRADA'}),/Já existe/);assert.throws(()=>apply(s,'team.save',{...s.teams[0]},asMember(s,'sdr1')),/gestão/);s=apply(s,'project.add',{name:'Privada'});assert.throws(()=>apply(s,'team.save',{project:'Privada',name:'Prospecção',memberIds:['sdr1']}),/acesso a esta operação/);s=apply(s,'team.save',{project:'Privada',name:'Só dono',memberIds:['owner']});assert.equal(visibleState(s,asMember(s,'partner')).teams.length,1);assert.throws(()=>apply(s,'team.save',{...s.teams.find(t=>t.project==='Privada'),project:'Meu projeto'},asMember(s,'partner')),/outra operação/);s=apply(s,'member.save',{...s.members.find(m=>m.id==='sdr1'),active:false,projects:[]});assert.ok(s.teams.every(t=>!t.memberIds.includes('sdr1')));});
test('origens contam todos os leads, canal separado e funil arquivado preservado',()=>{let s=upgradeState(demoState(user),'owner');const same=s.deals.slice(0,4).map(d=>({...d,project:'Mentoria Scale'}));const youtube=s.funnels.find(f=>f.project==='Mentoria Scale'&&f.name==='YouTube')!;youtube.active=false;same[0].funnelId=youtube.id;same[0].source='WhatsApp';same[1].funnelId='missing';same[2].funnelId=s.funnels.find(f=>f.project==='Consultoria Growth'&&f.name==='YouTube')!.id;same[3].funnelId=s.funnels.find(f=>f.project==='Mentoria Scale'&&f.name==='Direto / indicação / outros')!.id;const m=acquisitionMetrics(same,s.funnels);assert.equal(m.total,4);assert.equal(m.origins.reduce((n,r)=>n+r.count,0),4);assert.equal(m.channels.reduce((n,r)=>n+r.count,0),4);assert.equal(m.origins.find(r=>r.name==='YouTube')?.count,1);assert.equal(m.origins.find(r=>r.name==='Origem não informada')?.count,2);assert.equal(m.unspecified,3);assert.ok(m.channels.some(r=>r.name==='WhatsApp'));assert.deepEqual(acquisitionMetrics([],s.funnels),{total:0,unspecified:0,origins:[],channels:[]});});
test('padrões são idempotentes, personalizados por operação e arquivo preserva leads',()=>{let s=taskWorkspace();const original=s.funnels[0];s=apply(s,'funnel.save',{...original,name:'YouTube · conteúdo longo'});s=apply(s,'funnel.toggle',{id:original.id,active:false});s=apply(s,'funnel.defaults',{project:'Meu projeto'});s=apply(s,'funnel.defaults',{project:'Meu projeto'});assert.equal(s.funnels.length,ORIGENS_PADRAO);assert.equal(s.funnels[0].active,false);assert.equal(s.funnels[0].name,'YouTube · conteúdo longo');s=apply(s,'funnel.save',{project:'Meu projeto',name:'Live de lançamento',description:'Participantes da live de abertura',entry:'Link ao vivo'});assert.throws(()=>apply(s,'funnel.save',{project:'Meu projeto',name:'LIVE DE LANÇAMENTO',description:'Duplicado'}),/Já existe/);const f=s.funnels.at(-1)!;s=apply(s,'lead.save',{name:'Lead da live',funnelId:f.id});const d=s.deals[0];s=apply(s,'funnel.toggle',{id:f.id,active:false});assert.equal(s.deals[0].funnelId,f.id);s=apply(s,'lead.save',{...d,id:d.id,name:'Lead da live editado',funnelId:f.id});assert.throws(()=>apply(s,'lead.save',{name:'Novo lead',funnelId:f.id}),/Funil de origem inválido/);assert.equal(acquisitionMetrics(s.deals,s.funnels).origins[0].name,'Live de lançamento');assert.throws(()=>apply(s,'funnel.toggle',{id:f.id,active:true},asMember(s,'sdr1')),/gestão/);});

test('temperatura só aceita as três leituras, e fica no histórico',()=>{
 let s=lead();const dealId=s.deals[0].id;
 assert.throws(()=>apply(s,'lead.temperatura',{dealId,temperatura:'morno'}),/Temperatura/);
 s=apply(s,'lead.temperatura',{dealId,temperatura:'quente'});
 assert.equal(s.deals[0].temperature,'quente');
 assert.match(s.deals[0].history[0].text,/sem leitura -> quente/);
 s=apply(s,'lead.temperatura',{dealId,temperatura:''});
 assert.equal(s.deals[0].temperature,undefined);
});

test('devolver call exige motivo, cancela a reunião e volta o lead para o SDR',()=>{
 let s=lead();const dealId=s.deals[0].id;
 s=apply(s,'lead.save',{id:dealId,name:'Lead real',value:100000,ownerId:'owner',sdrId:'owner',closerId:'owner',source:'Instagram'});
 s=apply(s,'meeting.save',{dealId,start:future(2),ownerId:'owner',duration:45});
 assert.equal(s.deals[0].stage,'scheduled');
 assert.throws(()=>apply(s,'call.devolver',{dealId,motivo:''}),/por que/i);
 s=apply(s,'call.devolver',{dealId,motivo:'Fora do perfil',detalhe:'Queria outra coisa'});
 assert.equal(s.devolucoes.length,1);
 assert.equal(s.devolucoes[0].motivo,'Fora do perfil');
 assert.equal(s.meetings[0].status,'Cancelada','a reunião não vai acontecer, não pode ficar agendada');
 assert.equal(s.deals[0].stage,'booking','volta para o SDR remarcar');
 assert.match(s.deals[0].history[0].text,/Fora do perfil — Queria outra coisa/);
});

test('quem não é o closer da call nem gestão não devolve',()=>{
 let s=lead();const dealId=s.deals[0].id;
 s=apply(s,'lead.save',{id:dealId,name:'Lead real',value:100000,ownerId:'owner',sdrId:'owner',closerId:'owner',source:'Instagram'});
 const outro:Actor={id:'ze',isOwner:false,projects:['Meu projeto'],name:'Zé',role:'Closer',allLeads:true,finance:false,export:false};
 assert.throws(()=>apply(s,'call.devolver',{dealId,motivo:'Fora do perfil'},outro),/closer|permiss/i);
});

test('o quadro tem sete colunas e ninguém fica fora dele',()=>{
 const {COLUNAS_PIPELINE,colunaDe,STAGES}=require('../lib/crm') as typeof import('../lib/crm');
 // No-show virou coluna em 09/12: o lead que não apareceu ficava escondido no
 // meio de "Em conversa", com o horário queimado e sem ninguém vendo.
 assert.deepEqual([...COLUNAS_PIPELINE],['conversation','scheduled','noShow','callDone','won','lost','followup']);
 assert.equal(colunaDe('noShow'),'noShow');
 // Toda etapa que existe no sistema cai em alguma coluna: lead não some do quadro.
 for (const s of STAGES) assert.ok(COLUNAS_PIPELINE.includes(colunaDe(s.id)),`${s.id} ficou sem coluna`);
 assert.equal(colunaDe('booking'),'conversation','marcando call é o mesmo momento de em conversa');
 // FUP ganhou coluna em 19/11/2026: a call que termina em "me chama semana que
 // vem" tem trabalho pela frente e não podia ficar escondida em Call feita.
 assert.equal(colunaDe('followup'),'followup');
});

test('marcar a call como realizada move o lead para Call feita',()=>{
 let s=lead();const dealId=s.deals[0].id;
 s=apply(s,'meeting.save',{dealId,start:future(2),ownerId:'owner',duration:45});
 assert.equal(s.deals[0].stage,'scheduled');
 const m=s.meetings[0];
 s=apply(s,'feedback.save',{dealId,meetingId:m.id,kind:'Closer',pitch:'Pitch',reason:'Gostou',outcome:'followup',awarenessBefore:'Reconhece o problema',awarenessAfter:'Conhece a oferta'});
 s=apply(s,'meeting.status',{id:m.id,status:'Realizada'});
 assert.equal(s.deals[0].stage,'callDone','depois da call, o lead não pode continuar em "Call agendada"');
});

test('Hoje e Este mês saem do dia de Brasília, não do dia em UTC',()=>{
 // 19/11 às 22h em Brasília já é 20/11 em UTC. Quem olhasse o relógio UTC
 // mostraria o dia seguinte no "Hoje" — e o mês errado na virada do mês.
 const noite=new Date('2026-11-20T01:00:00Z');
 assert.equal(businessDay(noite),'2026-11-19');
 assert.deepEqual(periodRange({period:'hoje',from:'',to:''},noite),{from:'2026-11-19',to:'2026-11-19'});
 assert.deepEqual(periodRange({period:'ontem',from:'',to:''},noite),{from:'2026-11-18',to:'2026-11-18'});
 // Ontem no dia 1º é o último dia do mês anterior, não o dia 0.
 assert.deepEqual(periodRange({period:'ontem',from:'',to:''},new Date('2026-12-01T15:00:00Z')),{from:'2026-11-30',to:'2026-11-30'});
 assert.deepEqual(periodRange({period:'mes',from:'',to:''},noite),{from:'2026-11-01',to:'2026-11-19'});
 const viradaDoMes=new Date('2026-12-01T01:00:00Z'); // ainda 30/11 aqui
 assert.deepEqual(periodRange({period:'mes',from:'',to:''},viradaDoMes),{from:'2026-11-01',to:'2026-11-30'});
});
test('Mês passado pega o mês fechado, inclusive virando o ano',()=>{
 const agora=new Date('2026-11-19T15:00:00Z');
 assert.deepEqual(periodRange({period:'mesPassado',from:'',to:''},agora),{from:'2026-10-01',to:'2026-10-31'});
 const janeiro=new Date('2026-01-15T15:00:00Z');
 assert.deepEqual(periodRange({period:'mesPassado',from:'',to:''},janeiro),{from:'2025-12-01',to:'2025-12-31'});
 const marco=new Date('2028-03-10T15:00:00Z'); // fevereiro bissexto
 assert.deepEqual(periodRange({period:'mesPassado',from:'',to:''},marco),{from:'2028-02-01',to:'2028-02-29'});
});
test('o botão do período mostra o que está ativo',()=>{
 assert.equal(rotuloPeriodo({period:'hoje',from:'',to:''}),'Hoje');
 assert.equal(rotuloPeriodo({period:'ontem',from:'',to:''}),'Ontem');
 assert.equal(rotuloPeriodo({period:'mes',from:'',to:''}),'Este mês');
 assert.equal(rotuloPeriodo({period:'mesPassado',from:'',to:''}),'Mês passado');
 assert.equal(rotuloPeriodo({period:'custom',from:'2026-11-01',to:'2026-11-15'}),'01/11 – 15/11');
 assert.equal(rotuloPeriodo({period:'custom',from:'2026-11-11',to:'2026-11-11'}),'11/11');
 // Filtro antigo continua tendo nome: ninguém vê "Selecionar período" por ter
 // o filtro gravado de antes.
 assert.equal(rotuloPeriodo({period:'30',from:'',to:''}),'Últimos 30 dias');
 assert.equal(rotuloPeriodo({period:'all',from:'',to:''}),'Todo o período');
});

test('cadastro de lead não trava por dado faltando ou fora de formato',()=>{let s=emptyState(user);s=apply(s,'lead.save',{name:'',phone:'',email:'sem arroba',instagram:'@perfil_x',source:''});assert.equal(s.contacts[0].name,'@perfil_x');assert.equal(s.contacts[0].email,'sem arroba');s=apply(s,'lead.save',{name:'J',phone:'123'});assert.equal(s.contacts.find(c=>c.phone==='123')?.name,'J');s=apply(s,'lead.save',{});assert.ok(s.contacts.some(c=>c.name==='Lead sem nome'));});
