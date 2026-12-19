import {emptySuccess} from './success';
import {DURACAO_CALL} from './agenda';
import {semArquivados} from './reset';
import type {Prequal,PesosScore} from './score';
import type {SuccessState} from './success';
import {canFollowup,canManageLearning} from './lifecycle';
import type {Followup,Learning,OperationMap,AppNotice} from './lifecycle';
/* As cores do funil, na identidade AXO (Obsidian Chrome).
   A escala do MEIO do funil é PRATA, de claro a aço, e o azul marca só o
   começo (o lead que acabou de chegar) — "azul só como luz". Os dois extremos
   guardam a cor que INFORMA: verde para ganho, vermelho para perdido, âmbar
   para o que tem hora marcada. O roxo saiu: ele não existe nesta identidade,
   e era o que puxava o olho nos donuts da Visão geral. */
export const STAGES = [
  { id: 'conversation', name: 'Em conversa', short: 'Em conversa', color: '#7fa6ff' },
  { id: 'booking', name: 'Marcando call', short: 'Marcando call', color: '#c9ced6' },
  { id: 'scheduled', name: 'Call agendada', short: 'Call agendada', color: '#e6bd7e' },
  /* O lead que não apareceu tem coluna própria desde 09/12. Antes ele voltava
     para "Marcando call" com uma etiqueta, e isso o enterrava no meio da
     primeira coluna: quem abria o quadro não via que havia horário queimado
     esperando remarcação. A cor é da família do LOSS, mas mais apagada —
     no-show é ruim e não é perda, e as duas colunas ficam lado a lado. */
  { id: 'noShow', name: 'No-show', short: 'No-show', color: '#cf8fa0' },
  { id: 'callDone', name: 'Call feita', short: 'Call feita', color: '#8fb8c9' },
  { id: 'followup', name: 'FUP', short: 'Follow-up', color: '#aeb3bb' },
  { id: 'won', name: 'WIN', short: 'Venda ganha', color: '#7fd3ab' },
  { id: 'lost', name: 'LOSS', short: 'Venda perdida', color: '#f0909e' },
] as const;

/**
 * As colunas do quadro: Em conversa → Call agendada → No-show → Call feita →
 * WIN / LOSS / FUP.
 *
 * FUP virou coluna em 19/11/2026: a call que termina em "me chama semana que
 * vem" não é nem fechamento nem perda, e deixá-la empilhada em "Call feita"
 * escondia o trabalho que ainda existe. Quem está em FUP continua aparecendo
 * na tela Follow-up Infinito — a coluna não substitui a tela, dá o lugar dela
 * no quadro.
 *
 * `booking` continua fora do quadro: "marcando call" é o mesmo momento de "em
 * conversa" para quem olha o funil. Lead nessa etapa aparece na coluna para
 * onde a migração o levaria — ver scripts/migrar-etapas.mjs.
 */
export const COLUNAS_PIPELINE = ['conversation', 'scheduled', 'noShow', 'callDone', 'won', 'lost', 'followup'] as const;

/** Onde um lead aparece no quadro de cinco colunas. */
export function colunaDe(stage: Stage): typeof COLUNAS_PIPELINE[number] {
  if (stage === 'booking') return 'conversation';
  return stage as typeof COLUNAS_PIPELINE[number];
}

export type {NoShow} from './no-show';
import type {NoShow} from './no-show';
export type {Folha, PessoaDaFolha, PagamentoFeito} from './pagamentos';
import type {Folha} from './pagamentos';
export type {Isca, AtribuicaoDaIsca, PlataformaDaIsca} from './iscas';
import type {Isca, AtribuicaoDaIsca} from './iscas';
export type Assignment={experimentId:string;variant:'A'|'B';at:string;method:'random'|'manual'};
export type Funnel={id:string;project:string;name:string;description:string;entry:string;qualification:string;nextStep:string;active:boolean};
export type ProjectDetails={description:string;stageNotes:Record<string,{description:string;exit:string}>};
export type Experiment={id:string;project:string;name:string;kind:'SDR'|'Closer';hypothesis:string;variantA:string;variantB:string;status:'Ativo'|'Pausado'|'Encerrado';createdAt:string;funnelId:string;metric:'scheduled'|'won';assignOnCreate:boolean};
export type Feedback={id:string;project:string;dealId:string;meetingId?:string;actorId:string;actorName:string;kind:'SDR'|'Closer';at:string;pitch:string;reason:string;outcome:'won'|'lost'|'followup'|'qualified';awarenessBefore:string;awarenessAfter:string;action:string;resourceUrl:string;objections:string;experimentId:string;variant:''|'A'|'B'};
export const AWARENESS=['Não identificado','Não reconhece o problema','Reconhece o problema','Conhece soluções','Conhece a oferta','Pronto para decidir'];

export type Stage = typeof STAGES[number]['id'];

/** Etiqueta posta no card quando o closer dele é desativado. O lead não é
 *  redistribuído sozinho: quem escolhe closer é quem conhece a operação. */
export const AVISO_CLOSER_SAIU='closer saiu — remarcar';
/** Mesma ideia para o SDR: o lead aberto dele fica sem dono na prática. */
export const AVISO_SDR_SAIU='SDR saiu — reatribuir';
export type Role = 'Administrador' | 'Gestor' | 'SDR' | 'Closer' | 'Suporte/CS' | 'Editor';
export type Channel = 'Instagram' | 'WhatsApp' | 'E-mail' | 'TikTok' | 'Indicação' | 'Site';
export type Funcao = '' | 'SDR' | 'Closer';
/**
 * `role` é o nível de acesso; `funcao` é o que a pessoa faz na operação.
 *
 * Eram a mesma coisa, e isso impedia o caso óbvio: o sócio que fecha as vendas
 * precisa de acesso de Administrador e, ao mesmo tempo, tem de aparecer como
 * Closer nas métricas e entrar no rodízio. Quem não preenche `funcao` continua
 * valendo pelo `role`, como antes.
 */
/**
 * `comissaoPercent` é quanto a pessoa ganha sobre o líquido que ela gerou.
 *
 * Fica no membro, e não só na Divisão, porque o combinado deixou de ser igual
 * para todo closer. Vazio aqui herda o percentual da função na Divisão; vazio
 * nos dois, a tela mostra "defina a comissão" em vez de inventar zero — zero
 * no lugar de "não sei" é o tipo de número que vira discussão no fim do mês.
 */
/**
 * `senior` é a única marca de comissão que fica na pessoa.
 *
 * Os percentuais saíram da ficha em 28/11: a regra deixou de ser "cada um tem
 * o seu combinado" e passou a ser a divisão de UM bolo — dono 50%, papel comum
 * 5% e 10%, e o que sobra dividido igualmente entre os sêniores. Percentual
 * por pessoa nessa regra faria a soma de uma venda fechar diferente da soma de
 * outra, e o que a tela promete é que toda venda fecha em 100%.
 *
 * O combinado mora em `state.divisao`; a conta, em `lib/comissao.ts`.
 * `comissaoPercent` continua aqui porque é de outra conta, a da fatia de
 * sócio na Visão geral (`percentDaPessoa`).
 */
export type Member = { projects?: string[]; id: string; name: string; email: string; phone?: string; role: Role; funcao?: Funcao; comissaoPercent?: number | null; senior?: boolean; active: boolean; allLeads: boolean; finance: boolean; export: boolean };

/** O percentual que vale para a pessoa: o dela, ou o da função. `null` = não definido. */
export function percentDaPessoa(m: Member | undefined, divisao?: Divisao | null): number | null {
  if (!m) return null;
  if (typeof m.comissaoPercent === 'number' && m.comissaoPercent > 0) return m.comissaoPercent;
  const f = funcaoDe(m);
  if (f === 'SDR') return divisao?.sdrPercent ?? null;
  if (f === 'Closer') return divisao?.closerPercent ?? null;
  return percentDoSocio(m, divisao);
}
/**
 * A fatia de quem é SÓCIO da operação, e não SDR nem closer.
 *
 * Quem divide o resultado não aparece em lead nenhum: o dono não é SDR de
 * ninguém, então "Meu desempenho" abria vazio para ele. A fatia dele mora em
 * `divisao.socios`, casada pelo e-mail — que é o que a tela de Divisão
 * preenche.
 */
export function percentDoSocio(m: Member | undefined, divisao?: Divisao | null): number | null {
  if (!m) return null;
  const email = (m.email || '').trim().toLowerCase();
  if (!email) return null;
  const socio = (divisao?.socios ?? []).find((x) => (x.email || '').trim().toLowerCase() === email);
  return typeof socio?.percent === 'number' ? socio.percent : null;
}
export const funcaoDe = (m: {role: Role; funcao?: Funcao}): Funcao =>
  m.funcao || (m.role === 'SDR' || m.role === 'Closer' ? m.role : '');
export type Contact = { project?: string; id: string; name: string; company: string; email: string; phone: string; instagram: string; externalIds?: Record<string,string> };
export type Activity = { project?: string; id: string; at: string; actor: string; text: string };
export type Attachment = { id: string; name: string; size: number; type: string };
/**
 * `vendaRegistrada` é derivado, não gravado: diz se existe venda ativa amarrada
 * a este lead. Existe porque `visibleState` ZERA a lista de vendas para quem
 * não vê dinheiro — e, sem isso, o selo "Venda a registrar" do card ficava
 * aceso para sempre na tela de todo closer, inclusive depois de a venda ter
 * sido lançada. O selo precisa do fato; o valor continua fora do alcance dele.
 */
export type Deal = { /** O valor que o closer declarou no WIN, e quando. Fica guardado mesmo depois
 *  de a venda da plataforma chegar: é com ele que o card mostra a diferença. */
  valorDeclarado?: number; valorDeclaradoEm?: string;
  vendaRegistrada?: boolean; isca?: AtribuicaoDaIsca; noShow?: NoShow; deletedAt?: string; deletedBy?: string; stageAntes?: Stage; winReason?: string; resumoCall?: string; prequal?: Prequal; funnelId?: string; awareness?: string; temperature?: 'frio'|'aquecido'|'quente'; atribuidoEm?: string; wonAt?: string; experimentAssignments?: Assignment[]; id: string; contactId: string; stage: Stage; source: Channel; project: string; product: string; campaign: string; ownerId: string; sdrId: string; closerId: string; value: number; tags: string[]; notes: string; createdAt: string; updatedAt: string; followupAt?: string; lossReason?: string; history: Activity[]; attachments: Attachment[]; fields: Record<string,string> };
/**
 * Call devolvida pelo closer ao SDR. Vira metrica dos dois lados: quantas o SDR
 * entregou fora do perfil e quantas o closer recusou, sempre com o motivo.
 */
export type Devolucao = { id:string; at:string; project:string; dealId:string; sdrId:string; closerId:string; motivo:string };

export type SalesTeam = {id:string;project:string;name:string;description:string;memberIds:string[];active:boolean};
export type Task = { followupId?:string; description?:string; batchId?:string; completedAt?:string; project?: string; id: string; title: string; dealId: string; ownerId: string; due: string; priority: 'Alta' | 'Média' | 'Baixa'; done: boolean; createdAt: string; automationKey?: string; slaNotified?: Record<string,string> };
export type Meeting = { createdAt?: string; id: string; title: string; dealId: string; ownerId: string; start: string; duration: number; notes: string; status: 'Agendada' | 'Realizada' | 'Cancelada' | 'No-show'; link: string };
export type Fee = { project?: string; id: string; platform: string; method: 'Pix' | 'Boleto' | 'Cartão'; percent: number; fixed: number; installments: number; anticipation: number; days: number; effectiveAt: string; active: boolean };
export type Receipt = { id: string; gross: number; fee: number; net: number; at: string; note: string };
export type Sale = { id: string; dealId: string; gross: number; discount: number; amount: number; installments: number; method: string; platform: string; feeSnapshot: Fee | null; estimatedFee: number; estimatedNet: number; due: string; createdAt: string; receipts: Receipt[]; status: 'Ativa' | 'Cancelada' | 'Estornada' };
export type Message = { id: string; dealId: string; channel: string; text: string; at: string; direction: 'in' | 'out' | 'note'; status: 'received' | 'demo' | 'note' | 'draft' | 'sent' };
/**
 * Uma conversa de DM que ainda não virou lead.
 *
 * A DM entrava criando contato e oportunidade sozinha, e o CRM encheu de
 * "Contato Instagram · 1784…" que ninguém pediu: 124 cards de gente que só
 * mandou "oi". Agora a DM mora aqui, na caixa de entrada, e só vira lead
 * quando alguém da equipe clica em Cadastrar lead.
 *
 * `dealId` fica preenchido depois disso, e é o que liga a conversa à ficha.
 */
export type DmMensagem = { id: string; text: string; at: string; direction: 'in' | 'out' | 'note'; status: Message['status'] };
export type Dm = {
  id: string; project: string; channel: Channel; externalContactId: string;
  nome: string; instagram?: string; phone?: string; email?: string;
  ultimaEm: string; dealId?: string; mensagens: DmMensagem[];
};
export type Rule = { project?: string; id: string; name: string; description: string; event: 'lead_created' | 'stage_changed' | 'sla' | 'no_reply'; stage: string; action: 'task' | 'followup'; hours: number; enabled: boolean; runs: number };
export type AutomationLog = { id: string; at: string; ruleId: string; dealId: string; text: string };
/**
 * Quanto cada um leva. Nasce vazio de proposito: numero de comissao e de
 * sociedade e decisao do dono, e chutar aqui viraria relatorio errado com cara
 * de certo. Enquanto `preenchida` for falsa, quem consome (a IA, o extrato)
 * tem de dizer que falta configurar em vez de calcular.
 */
export type Divisao = {
  /** Quanto o dono leva de toda venda de mentoria. Padrão 50. */
  donoPercent?: number | null;
  sdrPercent: number | null;
  closerPercent: number | null;
  socios: { id: string; nome: string; email: string; percent: number | null }[];
  rodizio: { inicio: string; fim: string; dias: number[] } | null;
  atualizadoEm: string | null;
};

export type State = { iscas?: Isca[]; folha?: Folha; reset?: {em:string;por?:string;cards:string[];calls:string[];tasks:string[];followups:string[]}; lixeira?: Deal[]; scorePesos?: PesosScore; ocupacao?: { ownerId: string; start: string; duration: number }[]; disponibilidade?: { id: string; memberId: string; project: string; dia: number; inicio: string; fim: string }[]; dms?: Dm[]; rodizioLeads?:{ativo:boolean;minutos:number}; devolucoes:Devolucao[]; divisao?:Divisao; success:SuccessState; followups:Followup[]; learning:Learning; operationMaps:Record<string,OperationMap>; followupNotices:AppNotice[]; followupDaily:Record<string,string>; teams:SalesTeam[]; cloudAutomation?: {id:string;at:string}; schemaVersion: number; ownerId: string; projectDetails: Record<string,ProjectDetails>; funnels: Funnel[]; experiments: Experiment[]; feedback: Feedback[]; inboundIds?: string[]; contacts: Contact[]; deals: Deal[]; tasks: Task[]; meetings: Meeting[]; sales: Sale[]; fees: Fee[]; members: Member[]; messages: Message[]; rules: Rule[]; logs: AutomationLog[]; projects: string[]; lossReasons: string[]; audit: Activity[]; settings: { name: string; timezone: string; workingStart: string; workingEnd: string; slaHours: number; verComo?: boolean; instagramDms?: boolean }; integrations: Record<string, { account: string; notes: string; project?: string; channel?: string; instagramAccountId?: string; lastWebhookAt?: string }> };
export type Actor = { isOwner: boolean; projects: string[]; id: string; name: string; role: Role; allLeads: boolean; finance: boolean; export: boolean };
export const uid = () => crypto.randomUUID();
export const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/**
 * Valor numa moeda estrangeira, do jeito que a moeda escreve: "US$ 1.079,24".
 *
 * A venda em dólar é guardada já convertida em real (ver `lib/integracoes/cambio.ts`),
 * então isto serve só para mostrar de onde o número veio.
 */
export const moneyIn = (cents: number, currency: string) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency });
export const roundMoney = (n: number) => Math.round(n * 100);
/**
 * Nome curto para caber em aviso e em card: primeiro nome mais o primeiro
 * sobrenome de verdade.
 *
 * Pegar as duas primeiras palavras não serve em português: "Fulano de Tal
 * Silva" virava "Fulano de", porque a segunda palavra é preposição. Elas são
 * puladas, e um nome que só tem preposição depois do primeiro devolve o
 * primeiro sozinho.
 */
const PREPOSICOES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'del', 'di', 'du', 'van', 'von', 'la', 'le']);
export function nomeCurto(nome: string): string {
  const partes = String(nome ?? '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  const sobrenome = partes.slice(1).find(p => !PREPOSICOES.has(p.toLowerCase()));
  return sobrenome ? `${partes[0]} ${sobrenome}` : partes[0];
}

export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase();
export const stamp = (date: string, time = false) => date ? new Date(date).toLocaleString('pt-BR', time ? { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'America/Sao_Paulo' } : { day:'2-digit', month:'short', timeZone:'America/Sao_Paulo' }) : '—';
export const stageName = (id: string) => STAGES.find(s => s.id === id)?.name || id;
/**
 * O contato de um lead — e nunca `undefined`.
 *
 * O `!` que estava aqui era mentira: o documento visível é FILTRADO (operação,
 * isolamento por pessoa, lixeira), então existem cards cujo contato não veio
 * junto. Quem chamava `contactOf(state, d).name` numa lista dessas quebrava a
 * árvore inteira do React e a tela virava "This page couldn't load" — foi o
 * que derrubou a Lixeira com os 116 cards da importação. Agora a lista
 * continua desenhando, com o lugar do nome dizendo o que houve.
 */
const CONTATO_SUMIDO: Contact = {
  id: "", name: "Contato indisponível", company: "", email: "", phone: "", instagram: "",
};
export const contactOf = (state: State, deal: Deal): Contact =>
  state.contacts.find((c) => c.id === deal.contactId) ?? CONTATO_SUMIDO;
export function saleStatus(sale: Sale) {
  if (sale.status !== 'Ativa') return sale.status;
  const paid = sale.receipts.reduce((n,r) => n+r.gross,0);
  if (paid >= sale.amount) return 'Pago'; if (paid > 0) return 'Parcial';
  if (new Date(`${sale.due}T23:59:59-03:00`).getTime() < Date.now()) return 'Vencido'; return 'Pendente';
}
export function estimate(amount: number, fee: Fee | null) {
  const cost = fee ? Math.min(amount, Math.round(amount * (fee.percent + fee.anticipation) / 100) + fee.fixed) : 0;
  return { fee: cost, net: amount - cost };
}
export function emptyState(user: {userId:string; displayName:string; email:string}): State {
  return {
    schemaVersion:2,devolucoes:[],success:emptySuccess(),followups:[],learning:{tracks:[],lessons:[],progress:[],scripts:[],calls:[],onboarding:[],onboarded:[]},operationMaps:{},followupNotices:[],followupDaily:{},teams:[],ownerId:user.userId,projectDetails:{},funnels:[],experiments:[],feedback:[],contacts:[], deals:[], tasks:[], meetings:[], sales:[], fees:[], messages:[], logs:[], audit:[],
    members:[{ id:user.userId, name:user.displayName, email:user.email, role:'Administrador', active:true, allLeads:true, finance:true, export:true,projects:['Meu projeto'] }],
    projects:['Meu projeto'], lossReasons:['Preço', 'Momento inadequado', 'Sem resposta', 'Concorrente', 'Falta de interesse', 'Outro'],
    settings:{ name:'Meu workspace', timezone:'America/Sao_Paulo', workingStart:'09:00', workingEnd:'18:00', slaHours:4, instagramDms:false }, integrations:{},
    rules:[
      {id:'rule-new',name:'Todo lead merece atenção',description:'Criar tarefa de primeiro contato ao cadastrar um lead.',event:'lead_created',stage:'',action:'task',hours:2,enabled:true,runs:0},
      {id:'rule-fup',name:'Não deixe a conversa esfriar',description:'Criar tarefa de follow-up para oportunidades sem interação.',event:'no_reply',stage:'conversation',action:'task',hours:24,enabled:true,runs:0},
      {id:'rule-sla',name:'Acompanhar tarefas atrasadas',description:'Registrar um alerta quando uma tarefa ultrapassar o prazo.',event:'sla',stage:'',action:'task',hours:4,enabled:true,runs:0},
    ],
  };
}
export function demoState(user: {userId:string; displayName:string; email:string}): State {
  const s = emptyState(user); s.settings.name='AXO · Comercial'; s.projects=['Mentoria Scale', 'Consultoria Growth', 'Programa Essencial']; s.members[0].name='Você';
  s.members.push({id:'ana',projects:['Mentoria Scale'],name:'Ana Costa',email:'ana@example.com',role:'SDR',active:true,allLeads:false,finance:false,export:false},{id:'lucas',projects:['Mentoria Scale','Consultoria Growth'],name:'Lucas Martins',email:'lucas@example.com',role:'Closer',active:true,allLeads:true,finance:true,export:true});
  const at = (days:number,h=10) => {const base=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const d=new Date(base+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return new Date(d.toISOString().slice(0,10)+'T'+String(h).padStart(2,'0')+':00:00-03:00').toISOString();};
  s.fees=[{id:'fee-pix',platform:'Minha plataforma',method:'Pix',percent:0.99,fixed:0,installments:1,anticipation:0,days:0,effectiveAt:'2026-01-01',active:true},{id:'fee-card',platform:'Minha plataforma',method:'Cartão',percent:3.49,fixed:49,installments:1,anticipation:0,days:30,effectiveAt:'2026-01-01',active:true},{id:'fee-boleto',platform:'Minha plataforma',method:'Boleto',percent:0,fixed:249,installments:1,anticipation:0,days:2,effectiveAt:'2026-01-01',active:true}];
  const names=['Mariana Oliveira','Rafael Santos','Beatriz Almeida','Pedro Henrique','Juliana Rocha','Gabriel Lima','Camila Ferreira','Thiago Costa','Larissa Mendes','Bruno Ribeiro','Fernanda Souza','Diego Alves','Isabela Martins','Felipe Carvalho','Amanda Silva','Gustavo Pereira','Luana Barros','André Nascimento','Carolina Dias','Matheus Cardoso','Renata Azevedo','Vinícius Lopes','Sofia Moreira','Eduardo Freitas'];
  const companies=['Studio Aurora','RS Consultoria','Essência Design','PH Digital','Rocha & Co.','Lima Tech','Flora Studio','Costa Growth'];
  names.forEach((name,i)=>{
    const id=`deal-${i}`, cid=`contact-${i}`; const stage:Stage=i<5?'conversation':i<9?'booking':i<12?'scheduled':i<15?'followup':i<21?'won':'lost';
    const source:Channel=(['Instagram','WhatsApp','Instagram','Site','Indicação','E-mail'] as Channel[])[i%6];
    const owner=s.members[i%3].id, value=[490000,790000,250000,1200000,390000][i%5], createdAt=at(-(i%20));
    s.contacts.push({id:cid,name,company:companies[i%8],email:`contato${i+1}@example.com`,phone:`1190000${String(i+1).padStart(4,'0')}`,instagram:name.split(' ')[0].toLowerCase()+'.demo'});
    const deal:Deal={id,contactId:cid,stage,source,project:s.projects[i%3],product:i%3===0?'Mentoria 12 semanas':i%3===1?'Consultoria estratégica':'Programa de aceleração',campaign:'Orgânico',ownerId:owner,sdrId:'ana',closerId:'lucas',value,tags:[i%3===0?'Alta intenção':i%3===1?'Novo contato':'Qualificado'],notes:'Interessado em estruturar o processo comercial e aumentar as vendas. Retomar os objetivos na próxima conversa.',createdAt,updatedAt:at(-(i%4)),history:[{id:uid(),at:createdAt,actor:'Sistema',text:`Lead criado via ${source}.`},{id:uid(),at:at(-(i%3)),actor:'Ana Costa',text:`Movido para ${stageName(stage)}.`}],attachments:[],fields:{}};
    if(stage==='lost')deal.lossReason=s.lossReasons[(i-21)%3];if(stage==='followup')deal.followupAt=at(1);s.deals.push(deal);
    if(i<15)s.tasks.push({id:`task-${i}`,title:i<5?'Fazer primeiro contato':i<9?'Confirmar melhor horário':i<12?'Preparar call de diagnóstico':'Retomar proposta comercial',dealId:id,ownerId:owner,due:at(i%3-1,10+i%7),priority:i%3===0?'Alta':'Média',done:false,createdAt});
    if(stage==='scheduled')s.meetings.push({id:`meeting-${i}`,createdAt,title:'Call de diagnóstico',dealId:id,ownerId:owner,start:at(i-9,10+(i%3)*2),duration:DURACAO_CALL,notes:'Entender o momento e apresentar a proposta.',status:'Agendada',link:''});
    if(stage==='won'){const f=s.fees[i%3], costs=estimate(value,f), paid=i%3!==1;s.sales.push({id:`sale-${i}`,dealId:id,gross:value,discount:0,amount:value,installments:1,method:f.method,platform:f.platform,feeSnapshot:{...f},estimatedFee:costs.fee,estimatedNet:costs.net,due:at(i%3===1?7:-1).slice(0,10),createdAt:at(-(i%15)),receipts:paid?[{id:uid(),gross:value,fee:costs.fee,net:costs.net,at:at(-(i%12)),note:'Recebimento demonstrativo'}]:[],status:'Ativa'});}
    if(i<12)s.messages.push({id:`msg-${i}-1`,dealId:id,channel:source,text:'Olá! Vi o conteúdo de vocês e queria saber mais sobre a mentoria.',at:at(-(i%3),9),direction:'in',status:'received'},{id:`msg-${i}-2`,dealId:id,channel:source,text:`Olá, ${name.split(' ')[0]}! Que bom ter você por aqui. Me conta um pouco sobre o seu negócio?`,at:at(-(i%3),10),direction:'out',status:'demo'},{id:`msg-${i}-3`,dealId:id,channel:source,text:'Quero organizar melhor meu comercial e escalar as vendas. Podemos conversar?',at:at(-(i%3),11),direction:'in',status:'received'});
  });return s;
}
export function assert(ok:unknown,message:string):asserts ok {if(!ok)throw new Error(message);}
export function clean(v:unknown,max=300){return String(v??'').trim().slice(0,max);}
export function validDate(v:unknown){return typeof v==='string'&&Number.isFinite(new Date(v).getTime());}
export function amount(v:unknown,min=0,max=100000000000){const n=Number(v);assert(Number.isSafeInteger(n)&&n>=min&&n<=max,'Valor numérico inválido.');return n;}
export function canProject(project:string,a:Actor){return a.isOwner||a.projects.includes(project);}
/**
 * Cada um só vê o que é seu. (Decidido em 20/11/2026.)
 *
 * Era o contrário: o quadro era da operação inteira, para dois SDRs não
 * falarem com a mesma pessoa sem saber. A regra virou — o SDR vê os leads que
 * ele cadastrou, o closer vê as calls marcadas para ele, e só o dono vê tudo.
 *
 * **Quem manda é a FUNÇÃO, não o cargo.** Caio e Kaio são Administrador no
 * cadastro e continuam sendo, mas enxergam como Closer e como SDR. Cargo aqui
 * abre tela; quem decide qual lead aparece é `funcao`.
 *
 * Lead sem SDR e sem closer não é de ninguém: fica só com o dono até ele
 * atribuir. São 116 dos 118 leads que existiam quando a regra entrou.
 */
const VE_LEADS:Role[]=['Administrador','Gestor','SDR','Closer','Suporte/CS'];

/** As etapas que são trabalho do closer: é o que ele enxerga. */
const ETAPAS_DO_CLOSER:Stage[]=['scheduled','noShow','callDone','won','lost','followup'];

/**
 * Este lead aparece para esta pessoa?
 *
 * É o filtro de verdade, e mora no servidor: `visibleState` o aplica antes de
 * qualquer resposta de API, então não existe "esconder só na tela".
 */
export function veLead(d:Deal,a:Actor){
  if(!canProject(d.project,a))return false;
  if(a.isOwner)return true;
  if(!VE_LEADS.includes(a.role))return false;
  // Cadastrou ou responde pelo lead: é dele, em qualquer etapa. Sem isso, o
  // SDR perderia de vista o próprio lead no instante em que marcasse a call.
  if(d.sdrId===a.id||d.ownerId===a.id)return true;
  // O closer entra quando a call é dele, e só a partir do momento em que ela
  // existe: lead ainda em conversa é trabalho do SDR.
  /* `noShow` agora é etapa do closer (acima), então o lead que ele marcou
     continua à vista. A exceção pelo REGISTRO fica assim mesmo: ela cobre o
     lead que já saiu da coluna — movido para FUP, por exemplo — e ainda está
     dentro da janela de desfazer. Sem ela, mover o próprio lead faria o botão
     de voltar atrás sumir junto. */
  if(d.closerId===a.id)return ETAPAS_DO_CLOSER.includes(d.stage)||!!d.noShow;
  return false;
}
/**
 * O lead está na lixeira.
 *
 * Lixeira aqui é remoção reversível: o card sai do quadro, das buscas, das
 * métricas e do rodízio, mas continua no documento até um Administrador
 * apagar de vez. Quem separa os dois mundos é `visibleState` — ele tira os
 * removidos de `deals` e entrega em `lixeira`, então toda tela e todo cálculo
 * que lê `deals` já nasce sem eles, sem precisar lembrar de filtrar.
 */
export const naLixeira=(d:Deal)=>!!d.deletedAt;

export const accessible=veLead;
/**
 * Mover o card é de quem enxerga o card.
 *
 * Antes era de qualquer pessoa da operação, para ninguém pedir "move esse card
 * pra mim" no grupo. Com a regra de 20/11 isso deixou de fazer sentido: quem
 * não vê o lead também não o move, nem pela API.
 */
export const podeMoverLead=veLead;
/**
 * Mexe no lead quem responde por ele.
 *
 * `allLeads` e o cargo de Administrador saíram daqui em 20/11: eram o que
 * dava a Caio e Kaio o lead da equipe inteira, e a regra agora é a função.
 * Quem edita é o dono do CRM ou quem está no lead.
 */
export function podeEditarLead(d:Deal,a:Actor){return veLead(d,a)&&(a.isOwner||d.ownerId===a.id||d.sdrId===a.id||d.closerId===a.id);}
export function visibleState(entrada:State,a:Actor):State {
  /* O reset da operação some com os cards, calls e tarefas do período de
     teste antes de qualquer outra regra: o que foi arquivado não existe para
     a tela de ninguém. Ele não apaga nada — ver `lib/reset.ts`. */
  const s=semArquivados(entrada);
  const data=structuredClone(s),allowed=new Set(s.projects.filter(p=>canProject(p,a)));
  /* A FOLHA SAI AQUI, e sai inteira.
     Salário e chave Pix são o único dado do CRM que ninguém além de quem
     administra pode ver — nem de relance, nem numa exportação, nem num log.
     Esconder a aba no menu não bastaria: o documento inteiro vai para o
     navegador em `/api/crm`, e quem abrisse as ferramentas do navegador leria
     o Pix de todo mundo. Por isso o campo é APAGADO do objeto, e não
     esvaziado: campo vazio ainda diz que ele existe. */
  if(!(a.isOwner||a.role==='Administrador'))delete (data as {folha?:unknown}).folha;
  // A caixa de entrada é da operação, como o quadro: quem trabalha nela vê as
  // conversas dela, e só delas. Editor não cuida de lead e não vê DM nenhuma.
  data.dms=(data.dms||[]).filter(d=>allowed.has(d.project)&&(a.isOwner||VE_LEADS.includes(a.role)));
  data.projects=data.projects.filter(p=>allowed.has(p));data.projectDetails=Object.fromEntries(Object.entries(data.projectDetails).filter(([p])=>allowed.has(p)));
  // A data da venda manda quando ela existe; o WIN sem venda lançada usa a
  // hora em que o closer fechou. Sem esse `??`, todo WIN registrado na call
  // sumiria das métricas até alguém lançar o financeiro.
  data.lixeira=data.deals.filter(d=>naLixeira(d)&&accessible(d,a));
  data.deals=data.deals.filter(d=>!naLixeira(d)).filter(d=>accessible(d,a)).map(d=>{const venda=s.sales.find(x=>x.dealId===d.id&&x.status==='Ativa');return {...d,wonAt:venda?.createdAt??d.wonAt,vendaRegistrada:!!venda};});/* O contato de quem está na LIXEIRA vai junto. Sem ele, o card excluído
     existe sem nome: a tela da lixeira mostraria "Contato indisponível", e a
     checagem de telefone repetido no cadastro de lead não achava o lead
     excluído — ela compara pelo telefone do CONTATO, que tinha sido filtrado
     fora. O card continua fora do quadro; é só o nome e o telefone dele que
     passam a vir. */
  const contatosDaLixeira=new Set((data.lixeira||[]).map(d=>d.contactId));
  const ids=new Set(data.deals.map(d=>d.id)), contacts=new Set([...data.deals.map(d=>d.contactId),...contatosDaLixeira]);
  // Quem marca call precisa saber que o horário do closer está ocupado, mesmo
  // quando a call é de um lead que não é dele — senão o SDR escolhe um horário
  // que o servidor vai recusar. Vai só o bloco de tempo: sem lead, sem título.
  data.ocupacao=s.meetings.filter(m=>m.status==='Agendada'&&allowed.has(s.deals.find(d=>d.id===m.dealId)?.project||'')).map(m=>({ownerId:m.ownerId,start:m.start,duration:m.duration}));
  data.contacts=data.contacts.filter(c=>contacts.has(c.id));data.tasks=data.tasks.filter(t=>allowed.has(t.project||'')&&(!t.dealId||ids.has(t.dealId))&&(a.isOwner||t.ownerId===a.id));data.meetings=data.meetings.filter(m=>ids.has(m.dealId));data.messages=data.messages.filter(m=>ids.has(m.dealId));
  data.fees=data.fees.filter(f=>allowed.has(f.project||''));
  // Valor de venda segue a edicao, nao a visao: o closer ve o que vendeu, e nao
  // o faturamento do colega que aparece no mesmo quadro.
  const proprios=new Set(data.deals.filter(d=>podeEditarLead(d,a)).map(d=>d.id));
  if(!a.finance&&!a.isOwner){data.sales=[];data.fees=[];}else data.sales=data.sales.filter(x=>a.isOwner?ids.has(x.dealId):proprios.has(x.dealId));
  data.rules=data.rules.filter(r=>allowed.has(r.project||''));data.funnels=data.funnels.filter(f=>allowed.has(f.project));data.experiments=data.experiments.filter(e=>allowed.has(e.project));data.feedback=data.feedback.filter(f=>ids.has(f.dealId));
  data.members=data.members.filter(m=>a.isOwner||m.id===s.ownerId||m.id===a.id||(m.projects||[]).some(p=>allowed.has(p))).map(m=>({...m,projects:(m.projects||[]).filter(p=>allowed.has(p))}));
  data.teams=(data.teams||[]).filter(t=>allowed.has(t.project)).map(t=>({...t,memberIds:t.memberIds.filter(id=>data.members.some(m=>m.id===id&&m.active&&(m.id===s.ownerId||m.projects?.includes(t.project))))}));
  data.followups=data.followups.filter(f=>canFollowup(f,a));const followupIds=new Set(data.followups.map(f=>f.id));
  for(const key of ['tracks','lessons','scripts','calls','onboarding'] as const)data.learning[key]=(data.learning[key] as any[]).filter(x=>allowed.has(x.project)) as any;
  if(!canManageLearning(a))data.learning.lessons=data.learning.lessons.filter(l=>l.published).map(l=>({...l,questions:l.questions.map(q=>({id:q.id,question:q.question,options:q.options}))}));
  data.learning.progress=data.learning.progress.filter(p=>allowed.has(p.project)&&(canManageLearning(a)||p.memberId===a.id));data.learning.onboarded=data.learning.onboarded.filter(p=>allowed.has(p.project)&&(canManageLearning(a)||p.memberId===a.id));
  data.operationMaps=Object.fromEntries(Object.entries(data.operationMaps).filter(([p])=>allowed.has(p)));
  data.followupNotices=data.followupNotices.filter(n=>allowed.has(n.project)&&n.ownerId===a.id).map(n=>({...n,leadIds:n.leadIds.filter(id=>followupIds.has(id))}));data.followupDaily=Object.fromEntries(Object.entries(data.followupDaily).filter(([p])=>allowed.has(p)));
  data.success.cases=data.success.cases.filter(c=>allowed.has(c.project));data.success.notices=data.success.notices.filter(n=>allowed.has(n.project)&&n.ownerId===a.id);data.success.order=Object.fromEntries(Object.entries(data.success.order).filter(([p])=>allowed.has(p)));data.success.settings=Object.fromEntries(Object.entries(data.success.settings).filter(([p])=>allowed.has(p)));
  data.integrations=Object.fromEntries(Object.entries(data.integrations).filter(([,v])=>allowed.has(v.project||'')));
  if(!a.isOwner){data.audit=[];data.logs=data.logs.filter(x=>ids.has(x.dealId));data.inboundIds=[];}
  return data;
}
