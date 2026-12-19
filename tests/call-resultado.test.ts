import test from 'node:test';
import assert from 'node:assert/strict';
import {mutateState} from '../lib/commands';
import {emptyState,visibleState,COLUNAS_PIPELINE,colunaDe} from '../lib/crm';
import {estadoDoValor,DIAS_PARA_CONFIRMAR,motivoFinal,vendaPendente,MOTIVOS_LOSS,PRODUTOS_CALL,EH_DOWNSELL} from '../lib/call-resultado';
import {calcular} from '../lib/metricas';
import type {Actor,State} from '../lib/crm';

const dono={userId:'dono',displayName:'Guilherme',email:'g@x.com'};
const actor:Actor={isOwner:true,projects:['Meu projeto'],id:'dono',name:'Guilherme',
  role:'Administrador',allLeads:true,finance:true,export:true};

function comLead():{s:State;id:string}{
 let s=emptyState(dono);
 s=mutateState(s,{type:'lead.save',payload:{name:'Fulano',phone:'11999999999',project:'Meu projeto',
   ownerId:'dono',source:'Instagram',value:300000}},actor);
 return {s,id:s.deals[0].id};
}
const resultado=(s:State,id:string,payload:Record<string,unknown>)=>
 mutateState(s,{type:'call.resultado',payload:{dealId:id,...payload}},actor);

test('FUP tem coluna própria no quadro',()=>{
 assert.deepEqual([...COLUNAS_PIPELINE],['conversation','scheduled','noShow','callDone','won','lost','followup']);
 assert.equal(colunaDe('followup'),'followup','não cai mais em Call feita');
 assert.equal(colunaDe('booking'),'conversation','marcando call continua em Em conversa');
});

test('WIN fecha sem venda e entra na fila do Financeiro',()=>{
 const {s,id}=comLead();
 const depois=resultado(s,id,{resultado:'won',motivo:'Entendeu o método',resumo:'Topou na hora',valor:250000});
 const d=depois.deals[0];
 assert.equal(d.stage,'won');
 assert.equal(d.winReason,'Entendeu o método');
 assert.equal(d.value,250000,'o valor informado entra no card');
 assert.equal(depois.sales.length,0,'nenhuma venda é inventada');
 assert.equal(vendaPendente(d,depois.sales),true);
 assert.ok(d.wonAt,'a hora do fechamento fica no card');
 assert.equal(d.closerId,'dono','quem registrou vira o closer');
});

test('o WIN sem venda continua aparecendo nas métricas',()=>{
 // `wonAt` era derivado só da venda ativa. Sem o encosto no campo, todo
 // fechamento registrado na call sumiria do período.
 const {s,id}=comLead();
 const depois=resultado(s,id,{resultado:'won',motivo:'Prova social / case',resumo:'x',valor:459000});
 const visivel=visibleState(depois,actor);
 assert.ok(visivel.deals[0].wonAt,'a data chega a quem lê o estado visível');
});

test('WIN EXIGE VALOR, e ele fica marcado como provisório',()=>{
 /* A regra andou de um extremo ao outro. O valor saiu do WIN em 20/11 para não
    divergir da plataforma, e o preço apareceu em 02/12: um lead fechou com
    `value: 0` e a comissão de todo mundo naquele card deu zero, porque a venda
    nunca chegou. Fechamento sem número não serve para decidir nada. */
 const {s,id}=comLead();
 assert.throws(()=>resultado(s,id,{resultado:'won',motivo:'Entendeu o método',resumo:'x'}),
  /valor da venda/i,'WIN sem valor é recusado');
 assert.throws(()=>resultado(s,id,{resultado:'won',motivo:'Entendeu o método',resumo:'x',valor:0}),
  /valor da venda/i,'zero também não é valor');
 const depois=resultado(s,id,{resultado:'won',motivo:'Entendeu o método',resumo:'x',valor:459000});
 const d=depois.deals[0];
 assert.equal(d.value,459000);
 assert.equal(d.valorDeclarado,459000,'o declarado fica guardado à parte');
 assert.ok(d.valorDeclaradoEm,'e com a hora, que é o relógio do provisório');
});

test('LOSS exige motivo e grava o que foi escolhido',()=>{
 const {s,id}=comLead();
 assert.throws(()=>resultado(s,id,{resultado:'lost',resumo:'nada'}),/motivo/i);
 assert.throws(()=>resultado(s,id,{resultado:'lost',motivo:'Inventado',resumo:'nada'}),/motivo/i);
 const depois=resultado(s,id,{resultado:'lost',motivo:'Preço',resumo:'achou caro'});
 assert.equal(depois.deals[0].stage,'lost');
 assert.equal(depois.deals[0].lossReason,'Preço');
});

test('"Outro" guarda o texto, não a palavra Outro',()=>{
 assert.equal(motivoFinal('lost','Outro','sumiu do WhatsApp'),'Outro · sumiu do WhatsApp');
 assert.equal(motivoFinal('lost','Outro','   '),'','sem texto não vale');
 assert.equal(motivoFinal('lost','Preço','ignora'),'Preço');
 const {s,id}=comLead();
 const depois=resultado(s,id,{resultado:'lost',motivo:'Outro',motivoOutro:'sumiu do WhatsApp',resumo:'x'});
 assert.equal(depois.deals[0].lossReason,'Outro · sumiu do WhatsApp');
});

test('FUP exige data futura, vai pra coluna FUP e entra em Follow-ups',()=>{
 const {s,id}=comLead();
 assert.throws(()=>resultado(s,id,{resultado:'followup',resumo:'x'}),/data futura/i);
 assert.throws(()=>resultado(s,id,{resultado:'followup',followupAt:'2020-01-01T10:00:00Z',resumo:'x'}),/data futura/i);
 const quando=new Date(Date.now()+5*86400000).toISOString();
 const depois=resultado(s,id,{resultado:'followup',followupAt:quando,falta:'ver a proposta',resumo:'gostou'});
 const d=depois.deals[0];
 assert.equal(d.stage,'followup');
 assert.equal(colunaDe(d.stage),'followup');
 assert.equal(d.followupAt,quando);
 assert.equal(depois.followups.some(f=>f.dealId===id),true,'aparece na seção Follow-ups');
});

test('da coluna FUP o lead ainda vai pra WIN ou LOSS',()=>{
 const {s,id}=comLead();
 const quando=new Date(Date.now()+5*86400000).toISOString();
 let depois=resultado(s,id,{resultado:'followup',followupAt:quando,resumo:'gostou'});
 depois=resultado(depois,id,{resultado:'won',motivo:'Urgência de resultado',resumo:'voltou e fechou',valor:459000});
 assert.equal(depois.deals[0].stage,'won');
});

test('o motivo e o resumo alimentam as métricas por closer',()=>{
 const {s,id}=comLead();
 const depois=resultado(s,id,{resultado:'lost',motivo:'Sem caixa',resumo:'quer mas não tem agora'});
 const f=depois.feedback[0];
 assert.equal(f.dealId,id);
 assert.equal(f.kind,'Closer');
 assert.equal(f.outcome,'lost');
 assert.equal(f.reason,'Sem caixa');
 assert.equal(f.pitch,'quer mas não tem agora');
 assert.equal(f.actorId,'dono');
});

test('a venda lançada depois encosta no WIN sem duplicar',()=>{
 const {s,id}=comLead();
 let depois=resultado(s,id,{resultado:'won',motivo:'Condição de pagamento',resumo:'x',valor:300000});
 assert.equal(depois.sales.length,0);
 depois=mutateState(depois,{type:'venda.registrar',payload:{dealId:id,gross:300000,discount:0,
   method:'Pix',due:new Date().toISOString().slice(0,10),installments:1}},actor);
 assert.equal(depois.sales.length,1);
 assert.equal(depois.sales[0].dealId,id);
 assert.equal(vendaPendente(depois.deals[0],depois.sales),false);
 // Lançar de novo tem de ser recusado, senão o faturamento dobra.
 assert.throws(()=>mutateState(depois,{type:'venda.registrar',payload:{dealId:id,gross:300000,
   method:'Pix',due:new Date().toISOString().slice(0,10),installments:1}},actor),/já tem venda ativa/i);
});

test('a lista fechada de motivos de perda é a combinada',()=>{
 assert.deepEqual([...MOTIVOS_LOSS],
  ['Preço','Sem caixa','Momento','Não é o perfil','Não compareceu','Foi pro concorrente','Outro']);
});

// --- Mentoria x downsell nas métricas ---------------------------------------

function comEquipe(){
 let s=emptyState(dono);
 s.members.push({id:'closer',name:'Caio',email:'',role:'Closer',funcao:'Closer',active:true,
   allLeads:false,finance:false,export:false,projects:['Meu projeto']});
 s.members.push({id:'kaio',name:'Kaio',email:'',role:'Administrador',funcao:'SDR',active:true,
   allLeads:false,finance:false,export:false,projects:['Meu projeto']});
 return s;
}
const closer:Actor={isOwner:false,projects:['Meu projeto'],id:'closer',name:'Caio',
  role:'Closer',allLeads:false,finance:false,export:false};
function lead(s:State,nome:string){
 let novo=mutateState(s,{type:'lead.save',payload:{name:nome,phone:'1199999'+nome.length,
   project:'Meu projeto',ownerId:'kaio',source:'Instagram',value:0,closerId:'closer'}},actor);
 const id=novo.deals[0].id;
 // A call precisa estar marcada para o closer enxergar o card: desde 20/11 ele
 // só vê de Call agendada em diante, e lead em conversa é trabalho do SDR. A
 // etapa é posta direto porque mover pela porta da frente exigiria agendar uma
 // reunião, que não é o que estes testes exercitam.
 novo.deals[0].stage='scheduled';
 return {s:novo,id};
}
const periodo={de:'2020-01-01',ate:'2030-01-01',operacao:''};

test('mentoria e downsell contam separado, com taxa por closer',()=>{
 let s=comEquipe();
 let r=lead(s,'Um');s=r.s;
 s=mutateState(s,{type:'call.resultado',payload:{dealId:r.id,resultado:'won',
   motivo:'Entendeu o método',resumo:'x',valor:500000,produto:PRODUTOS_CALL[0]}},closer);
 r=lead(s,'Dois');s=r.s;
 s=mutateState(s,{type:'call.resultado',payload:{dealId:r.id,resultado:'won',
   motivo:'Condição de pagamento',resumo:'x',valor:40000,produto:PRODUTOS_CALL[1]}},closer);

 const m=calcular(s,[],periodo).closers.find(c=>c.id==='closer')!;
 assert.equal(m.wins,2);
 assert.equal(m.winsMentoria,1);
 assert.equal(m.winsDownsell,1);
 assert.equal(m.valorMentoriaCents,500000);
 assert.equal(m.valorDownsellCents,40000);
 assert.equal(m.valorVendidoCents,540000,'o total continua sendo a soma dos dois');
 assert.equal(m.taxaDownsell,50);
 assert.equal(EH_DOWNSELL(PRODUTOS_CALL[1]),true);
 assert.equal(EH_DOWNSELL(PRODUTOS_CALL[0]),false);
});

test('a tabela de closer não lista quem é SDR',()=>{
 // O Kaio é SDR e já apareceu como closer de um card. Ele não pode entrar no
 // ranking de closers por causa disso.
 let s=comEquipe();
 const r=lead(s,'Tres');s=r.s;
 s.deals[0].closerId='kaio';
 const m=calcular(s,[],periodo);
 assert.equal(m.closers.some(c=>c.id==='kaio'),false,'SDR fora da tabela de closer');
 assert.equal(m.closers.some(c=>c.id==='closer'),true);
 assert.equal(m.sdrs.some(x=>x.id==='kaio'),true,'e continua na tabela de SDR');
 assert.equal(m.sdrs.some(x=>x.id==='closer'),false,'closer fora da tabela de SDR');
});

test('produto fora da lista cai na mentoria, nunca em texto solto',()=>{
 let s=comEquipe();
 const r=lead(s,'Quatro');s=r.s;
 s=mutateState(s,{type:'call.resultado',payload:{dealId:r.id,resultado:'won',
   motivo:'Prova social / case',resumo:'x',valor:459000,produto:'Qualquer coisa'}},closer);
 assert.equal(s.deals[0].product,PRODUTOS_CALL[0]);
});

// --- o valor provisório do WIN ---------------------------------------------
//
// `estadoDoValor` é a frase que o card mostra. Ela existe porque "WIN com
// R$ 4.590" e "WIN com R$ 4.590 que a plataforma nunca confirmou" são duas
// coisas muito diferentes para quem olha o painel, e durante doze dias o CRM
// mostrou as duas iguais.

const DIA = 86_400_000;
const HOJE = Date.parse('2026-12-10T12:00:00.000Z');

test('sem valor nenhum, o card não promete nada', () => {
 assert.deepEqual(estadoDoValor({vendaCents: 0, agora: HOJE}), {tipo: 'sem-valor'});
 assert.deepEqual(estadoDoValor({declaradoCents: 0, declaradoEm: '2026-12-09T12:00:00.000Z', vendaCents: 0, agora: HOJE}),
  {tipo: 'sem-valor'});
});

test('declarado e sem venda ainda: aguardando', () => {
 const e = estadoDoValor({declaradoCents: 459000, declaradoEm: '2026-12-09T12:00:00.000Z', vendaCents: 0, agora: HOJE});
 assert.equal(e.tipo, 'aguardando');
 assert.equal(e.tipo === 'aguardando' && e.valorCents, 459000);
});

test(`passados ${DIAS_PARA_CONFIRMAR} dias sem venda, vira "não confirmada"`, () => {
 const seisDias = estadoDoValor({declaradoCents: 459000, declaradoEm: new Date(HOJE - 6 * DIA).toISOString(), vendaCents: 0, agora: HOJE});
 assert.equal(seisDias.tipo, 'aguardando', 'no sexto dia ainda é espera');
 const seteDias = estadoDoValor({declaradoCents: 459000, declaradoEm: new Date(HOJE - 7 * DIA).toISOString(), vendaCents: 0, agora: HOJE});
 assert.equal(seteDias.tipo, 'nao-confirmada');
 assert.equal(seteDias.tipo === 'nao-confirmada' && seteDias.dias, 7);
});

test('a venda da plataforma CONFIRMA, e nunca soma em cima', () => {
 const e = estadoDoValor({declaradoCents: 459000, declaradoEm: '2026-12-09T12:00:00.000Z', vendaCents: 459000, agora: HOJE});
 assert.deepEqual(e, {tipo: 'confirmada', valorCents: 459000});
});

test('valores diferentes: os DOIS ficam, com a diferença', () => {
 const menos = estadoDoValor({declaradoCents: 459000, declaradoEm: '2026-12-09T12:00:00.000Z', vendaCents: 400000, agora: HOJE});
 assert.deepEqual(menos, {tipo: 'divergente', valorCents: 400000, declaradoCents: 459000, diferencaCents: 59000});
 const mais = estadoDoValor({declaradoCents: 400000, declaradoEm: '2026-12-09T12:00:00.000Z', vendaCents: 459000, agora: HOJE});
 assert.deepEqual(mais, {tipo: 'divergente', valorCents: 459000, declaradoCents: 400000, diferencaCents: -59000});
});

test('venda sem declarado nenhum é só confirmada', () => {
 // É o card que nasceu de compra: tem venda e nunca passou por call.
 assert.deepEqual(estadoDoValor({vendaCents: 459000, agora: HOJE}), {tipo: 'confirmada', valorCents: 459000});
});

test('data de declaração ilegível não vira "não confirmada" por acidente', () => {
 const e = estadoDoValor({declaradoCents: 459000, declaradoEm: 'ontem', vendaCents: 0, agora: HOJE});
 assert.equal(e.tipo, 'aguardando', 'na dúvida, espera — acusar o closer por um campo quebrado é pior');
});
