import {canProject,uid} from './crm';
import type {Actor,State,Deal} from './crm';
export const OBJECTIONS=['Sem dinheiro agora','Achou caro','Sem tempo','Precisa falar com cônjuge/sócio','Não confia / quer mais prova','Já tentou antes e não deu certo','Vai pensar','Não respondeu mais (sumiu)','Outra'];
export const STOPS=[{id:'dm',label:'DM',icone:'dm'},{id:'whatsapp',label:'WhatsApp',icone:'whatsapp'},{id:'call',label:'Call não fechou',icone:'call'}] as const;
export const CHECKS=[['knowsChannel','Conhece o canal?'],['watchedYoutube','Já viu vídeo do YouTube?'],['receivedGift','Já recebeu a isca?'],['boughtEntry','Comprou o LTA?'],['hasBudget','Tem dinheiro para investir?']] as const;
export type Followup={id:string;project:string;dealId:string;name:string;phone:string;ownerId:string;stop:''|'dm'|'whatsapp'|'call';objection:string;otherObjection:string;knowsChannel:boolean;watchedYoutube:boolean;receivedGift:boolean;boughtEntry:boolean;hasBudget:boolean;lastContact:string;returnDate:string;status:'active'|'bought'|'discarded';createdAt:string;updatedAt:string;lastStaleTask?:string;notes:{id:string;text:string;authorId:string;author:string;at:string}[]};
export type LearningTrack={id:string;project:string;name:string;role:'SDR'|'Closer'|'Suporte/CS';description:string;active:boolean};
export type QuizQuestion={id:string;question:string;options:string[];answer?:number};
export type Lesson={id:string;project:string;trackId:string;module:string;title:string;text:string;videoUrl:string;pdfUrl:string;file?:{id:string;name:string};questions:QuizQuestion[];published:boolean;version:number;order:number};
export type LearningProgress={id:string;project:string;memberId:string;lessonId:string;version:number;done:boolean;score:number;answers:number[];at:string};
export type ObjectionScript={id:string;project:string;objection:string;dm:string;whatsapp:string;call:string};
export type ModelCall={id:string;project:string;title:string;url:string;outcome:'won'|'lost';objection:string;lesson:string};
export type OnboardingItem={id:string;project:string;title:string;active:boolean};
export type OnboardingDone={project:string;itemId:string;memberId:string;at:string};
export type MapNode={id:string;title:string;type:'acquisition'|'sales'|'automation'|'after';x:number;y:number;description:string;automatic:boolean;automation:string;tool:string;ownerId:string;metric:'leads'|'calls'|'sales'|'followup'|'none'};
export type OperationMap={project:string;nodes:MapNode[];edges:{id:string;source:string;target:string}[];updatedAt:string};
export type AppNotice={id:string;project:string;ownerId:string;date:string;count:number;leadIds:string[];read:boolean};
export type Learning={tracks:LearningTrack[];lessons:Lesson[];progress:LearningProgress[];scripts:ObjectionScript[];calls:ModelCall[];onboarding:OnboardingItem[];onboarded:OnboardingDone[];seeded?:string[]};
export function brazilDate(now:Date|string=new Date()){return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));}
export function validDay(v:unknown):v is string{return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;}
export function daysWithoutContact(f:Followup,now:Date|string=new Date()){return validDay(f.lastContact)?Math.max(0,Math.round((Date.parse(brazilDate(now)+'T12:00:00Z')-Date.parse(f.lastContact+'T12:00:00Z'))/86400000)):null;}
export function heat(f:Followup){const score=CHECKS.filter(([key])=>f[key]).length;return {score,key:score<2?'cold':score<4?'warm':'hot',label:score<2?'Frio':score<4?'Morno':'Quente'};}
export const canManageLearning=(a:Actor)=>a.isOwner||a.role==='Administrador';
/**
 * Gerir o follow-up da equipe inteira é só do dono do CRM desde 20/11.
 *
 * O cargo de Administrador saiu daqui junto com a regra de "cada um só vê o
 * que é seu": Caio e Kaio são Administrador no cadastro, e por este caminho
 * continuariam vendo o FUP de todo mundo.
 */
export const canManageFollowup=(a:Actor)=>a.isOwner;
export const canFollowup=(f:Followup,a:Actor)=>canProject(f.project,a)&&(canManageFollowup(a)||f.ownerId===a.id);
export function followupIncomplete(f:Followup){return !f.stop||!f.objection||!validDay(f.lastContact)||(f.objection==='Outra'&&!f.otherObjection);}
export function blankFollowup(project:string,ownerId:string,now=new Date().toISOString()):Followup{return{id:uid(),project,dealId:'',name:'',phone:'',ownerId,stop:'',objection:'',otherObjection:'',knowsChannel:false,watchedYoutube:false,receivedGift:false,boughtEntry:false,hasBudget:false,lastContact:'',returnDate:'',status:'active',createdAt:now,updatedAt:now,notes:[]};}
// Entering FUP is atomic with the pipeline move. Reuse the opportunity's record;
// moving a card is not evidence that a conversation happened today.
export function syncPipelineFollowup(s:State,d:Deal,now=new Date().toISOString(),options:{enter?:boolean;actor?:Pick<Actor,'id'|'name'>;context?:string;returnAt?:string}={}){
 const contact=s.contacts.find(c=>c.id===d.contactId&&c.project===d.project);if(!contact)return;
 const linked=s.followups.filter(f=>f.dealId===d.id&&f.project===d.project);
 let f=linked.find(f=>f.status==='active')||linked.slice().sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
 if(f&&!options.enter){if(f.status==='active'&&options.returnAt&&Number.isFinite(Date.parse(options.returnAt))){f.returnDate=brazilDate(options.returnAt);f.updatedAt=now;}return f;}
 if(!f){
  const received=s.messages.filter(m=>m.dealId===d.id&&m.direction==='in'&&m.status==='received'&&Number.isFinite(Date.parse(m.at))&&Date.parse(m.at)<=Date.parse(now)).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
  const channel=received?.channel||d.source;
  const called=s.meetings.some(m=>m.dealId===d.id&&m.status==='Realizada');
  f={...blankFollowup(d.project,d.ownerId,now),id:`followup:${d.id}`,dealId:d.id,name:contact.name,phone:contact.phone,stop:called?'call':channel==='Instagram'?'dm':channel==='WhatsApp'?'whatsapp':'',lastContact:received?brazilDate(received.at):''};
  if(d.notes)f.notes.push({id:uid(),text:`Contexto do pipeline: ${d.notes}`,authorId:'system',author:'Sistema',at:now});
  s.followups.unshift(f);
 }
 if(options.enter){f.status='active';f.name=contact.name;f.phone=contact.phone;f.updatedAt=now;}
 const returnAt=options.returnAt||(!f.returnDate?d.followupAt:undefined);
 if(returnAt&&Number.isFinite(Date.parse(returnAt)))f.returnDate=brazilDate(returnAt);
 f.notes.unshift({id:uid(),text:`${options.enter?'Entrada em FUP pelo pipeline.':'Incluído a partir da etapa FUP do pipeline.'}${options.context?` ${options.context}`:''}`,authorId:options.actor?.id||'system',author:options.actor?.name||'Sistema',at:now});
 return f;
}
export function followupSummary(rows:Followup[],now:Date|string=new Date()){
 const today=brazilDate(now),active=rows.filter(f=>f.status==='active'),red=active.filter(f=>(daysWithoutContact(f,now)??0)>=14),due=active.filter(f=>f.returnDate===today),late=active.filter(f=>f.returnDate&&f.returnDate<today);
 const group=(key:(f:Followup)=>string)=>{const m=new Map<string,number>();for(const f of active){const k=key(f);m.set(k,(m.get(k)||0)+1);}return [...m].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));};
 const pairs=group(f=>`${f.objection==='Outra'?f.otherObjection:f.objection||'Objeção não informada'}\u0000${STOPS.find(x=>x.id===f.stop)?.label||'Etapa não informada'}`),top=pairs[0];
 return {active,total:active.length,red:red.length,today:due.length,late:late.length,toContact:active.filter(f=>f.returnDate&&f.returnDate<=today||(daysWithoutContact(f,now)??0)>=14),objections:group(f=>f.objection||'Não informada'),stops:group(f=>STOPS.find(x=>x.id===f.stop)?.label||'Não informada'),levels:group(f=>heat(f).label),bottleneck:top?{objection:top.name.split('\u0000')[0],stop:top.name.split('\u0000')[1],count:top.count}:null};
}
export function defaultMap(project:string):OperationMap{
 const specs:[string,string,MapNode['type'],number,number,string,boolean,string,MapNode['metric']][]=[
 ['traffic','Tráfego','acquisition',40,80,'Meta Ads, orgânico, curso de entrada e indicação.',false,'Meta Ads / canais orgânicos','leads'],['utm','Captura com UTM','automation',310,80,'Guardar a origem e a campanha no cadastro. A integração externa precisa ser conectada.',true,'Formulário / site','none'],['form','Pré-qualificação','acquisition',580,80,'Conhecer o momento e o objetivo da pessoa.',false,'Formulários','none'],['sdr','SDR','sales',850,80,'Entender o cenário e definir o próximo passo.',false,'AXO CRM','none'],['dm','DM','sales',1120,0,'Continuar a conversa no Instagram.',false,'Instagram','none'],['whatsapp','WhatsApp','sales',1120,180,'Conversar e combinar o horário.',false,'WhatsApp','none'],['scheduled','Call agendada','sales',1390,80,'Confirmar o horário e preparar a conversa.',false,'Agenda do CRM','calls'],['closer','Closer','sales',1660,80,'Apresentar a proposta e registrar o resultado.',false,'AXO CRM','none'],['sale','Venda','automation',1930,80,'Registrar a venda. Recebimento por webhook depende da plataforma conectada.',true,'Plataforma de pagamento','sales'],['after','Pós-venda · 7 dias','after',1930,380,'Acompanhar acesso e dificuldades. Risco: verde = bem; laranja = precisa de ajuda; vermelho = atenção agora.',false,'Cursos e nutrição','none'],['result','Resultado do aluno','after',1660,380,'Registrar os avanços alcançados pelo aluno.',false,'Área do aluno','none'],['referral','Depoimento + indicação','after',1390,380,'Pedir o relato e a indicação no momento certo.',false,'Equipe / formulário','none'],['followup','Follow-up Infinito','sales',850,400,'Retomar com contexto até a decisão da pessoa.',false,'AXO CRM','followup']];
 const links=[['traffic','utm'],['utm','form'],['form','sdr'],['sdr','dm'],['sdr','whatsapp'],['dm','scheduled'],['whatsapp','scheduled'],['scheduled','closer'],['closer','sale'],['sale','after'],['after','result'],['result','referral'],['referral','traffic'],['dm','followup'],['whatsapp','followup'],['closer','followup'],['followup','scheduled']];
 return{project,nodes:specs.map(([id,title,type,x,y,description,automatic,tool,metric])=>({id,title,type,x,y,description,automatic,tool,metric,ownerId:'',automation:automatic?'Planejado: conectar a ferramenta para executar.':'A equipe realiza esta etapa.'})),edges:links.map(([source,target],i)=>({id:'edge-'+i,source,target})),updatedAt:''};
}
export function ensureLifecycle(s:State){
 s.followups||=[];s.learning||={tracks:[],lessons:[],progress:[],scripts:[],calls:[],onboarding:[],onboarded:[]};s.operationMaps||={};s.followupNotices||=[];s.followupDaily||={};
 // A semente de treinamento entra UMA vez por operação e fica registrada em
 // `learning.seeded`. Antes o guarda era "já existe trilha deste projeto?", e
 // isso tornava a semente impossível de apagar: quem excluía as trilhas de
 // exemplo via tudo voltar no próximo carregamento.
 s.learning.seeded||=[];
 for(const project of s.projects){s.operationMaps[project]||=defaultMap(project);if(s.learning.seeded.includes(project)||s.learning.tracks.some(t=>t.project===project)){if(!s.learning.seeded.includes(project))s.learning.seeded.push(project);continue;}s.learning.seeded.push(project);const prefix=encodeURIComponent(project);
  for(const [i,role] of (['SDR','Closer','Suporte/CS'] as const).entries()){const id=`track:${prefix}:${i}`;s.learning.tracks.push({id,project,name:role==='SDR'?'Começar uma boa conversa':role==='Closer'?'Conduzir a decisão':'Cuidar de quem comprou',role,description:role==='SDR'?'Ouvir, entender e combinar o próximo passo.':role==='Closer'?'Diagnóstico, proposta e retorno com contexto.':'Acesso, dúvidas e acompanhamento.',active:true});
   s.learning.lessons.push({id:`lesson:${prefix}:${i}`,project,trackId:id,module:'Primeiros passos',title:role==='SDR'?'Conheça a pessoa antes da oferta':role==='Closer'?'Entenda a dúvida antes de responder':'Ajude no primeiro passo',text:role==='SDR'?'Comece perguntando o objetivo da pessoa. Ouça a resposta e registre o contexto no CRM. Confirme a origem e combine uma próxima ação com data.':role==='Closer'?'Pergunte o que ainda falta para decidir. Escute sem interromper. Responda à dúvida real, sem pressionar. Registre a objeção, o resultado e a data do retorno.':'Confirme se a pessoa conseguiu acessar o curso. Pergunte qual é o primeiro objetivo. Se houver dificuldade, registre o pedido e combine um prazo de resposta.',videoUrl:'',pdfUrl:'',questions:[{id:'q1',question:'O que vem primeiro?',options:['Ouvir e entender o contexto','Enviar a oferta sem perguntar'],answer:0},{id:'q2',question:'Onde guardar o que foi combinado?',options:['Só na memória','No CRM, com uma próxima ação'],answer:1},{id:'q3',question:'Como retomar uma conversa?',options:['Com contexto e respeito ao momento da pessoa','Insistindo sem considerar a resposta'],answer:0}],published:true,version:1,order:1});}
  for(const [i,objection] of OBJECTIONS.entries()){const question=['Qual momento faria sentido para retomar?','O que você precisa entender melhor sobre o valor?','Como está sua disponibilidade neste momento?','O que vocês precisam alinhar para decidir?','Qual dúvida você gostaria de esclarecer primeiro?','O que faltou na experiência anterior?','O que você ainda está avaliando?','Ainda faz sentido conversarmos sobre isso?','O que ficou faltando para você decidir?'][i];s.learning.scripts.push({id:`script:${prefix}:${i}`,project,objection,dm:`Oi, [nome]! Retomando nossa conversa: ${question}`,whatsapp:`Oi, [nome]! Pensei no que você comentou. ${question} Se preferir, combinamos outro momento.`,call:`Quero entender sua dúvida antes de seguir. ${question} [Ouça e confirme o que entendeu antes de responder.]`});}
  ['Conhecer a operação e o produto','Conferir meus acessos','Estudar minha trilha','Revisar as respostas para objeções','Acompanhar uma call com a equipe'].forEach((title,i)=>s.learning.onboarding.push({id:`onboard:${prefix}:${i}`,project,title,active:true}));
 }
 // Existing lost opportunities enter a pending queue: never invent contact dates or objections.
 for(const d of s.deals.filter(d=>d.stage==='lost'))if(!s.followups.some(f=>f.dealId===d.id)){const c=s.contacts.find(c=>c.id===d.contactId);if(c)s.followups.push({...blankFollowup(d.project,d.ownerId,d.updatedAt),id:`followup:${d.id}`,dealId:d.id,name:c.name,phone:c.phone});}
 for(const d of s.deals.filter(d=>d.stage==='followup'))syncPipelineFollowup(s,d);
}
export function runFollowupAutomation(s:State,now:Date|string=new Date(),allowedProjects=s.projects){
 const date=brazilDate(now),hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(new Date(now))),at=new Date(now).toISOString();
 for(const f of s.followups.filter(f=>f.status==='active'&&allowedProjects.includes(f.project))){const member=s.members.find(m=>m.id===f.ownerId&&m.active&&(m.id===s.ownerId||m.projects?.includes(f.project)));if(!member)continue;
  if((daysWithoutContact(f,now)??0)>=14&&f.lastStaleTask!==f.lastContact){const automationKey=`followup:${f.id}:${f.lastContact}`;if(!s.tasks.some(t=>t.automationKey===automationKey))s.tasks.unshift({id:uid(),project:f.project,title:`Retomar conversa com ${f.name}`,description:'Abra Follow-up Infinito para ver o contexto e registrar o contato.',dealId:'',ownerId:f.ownerId,followupId:f.id,due:`${date}T18:00:00-03:00`,priority:'Alta',done:false,createdAt:at,automationKey});f.lastStaleTask=f.lastContact;}
 }
 if(hour<8)return;
 for(const project of allowedProjects){if(s.followupDaily[project]===date)continue;s.followupDaily[project]=date;const due=followupSummary(s.followups.filter(f=>f.project===project),now).toContact;for(const ownerId of new Set(due.map(f=>f.ownerId))){const rows=due.filter(f=>f.ownerId===ownerId);if(!s.members.some(m=>m.id===ownerId&&m.active&&(m.id===s.ownerId||m.projects?.includes(project))))continue;s.followupNotices.unshift({id:`followup:${encodeURIComponent(project)}:${ownerId}:${date}`,project,ownerId,date,count:rows.length,leadIds:rows.map(f=>f.id),read:false});}}
 s.followupNotices=s.followupNotices.filter(n=>Date.parse(date)-Date.parse(n.date)<=90*86400000);
}
export function syncFollowupSale(s:State,d:Deal){for(const f of s.followups.filter(f=>f.dealId===d.id&&f.status==='active')){f.status='bought';f.updatedAt=new Date().toISOString();}}
