// Cada número destes vai parar numa conversa sobre dinheiro com uma pessoa da
// equipe. Então o que está testado aqui não é "a função roda": é a definição de
// cada métrica, no caso em que ela costuma estar errada.
import test from 'node:test';
import assert from 'node:assert/strict';
import {calcular,JANELA_CREDITO_DIAS,type VendaExterna} from '../lib/metricas';
import type {Deal,Meeting,Message,State} from '../lib/crm';

const DIA=86_400_000;
const AGORA=Date.parse('2026-11-18T12:00:00.000Z');
const iso=(dias:number,horas=0)=>new Date(AGORA-dias*DIA+horas*3600000).toISOString();
const periodo={de:iso(30),ate:iso(-1)};

const lead=(x:Partial<Deal>):Deal=>({
 id:'d1',contactId:'c1',stage:'conversation',source:'Instagram',project:'Mentoria',product:'',campaign:'',
 ownerId:'sdr',sdrId:'sdr',closerId:'closer',value:0,tags:[],notes:'',createdAt:iso(10),updatedAt:iso(1),
 history:[],attachments:[],fields:{},...x,
});
const call=(x:Partial<Meeting>):Meeting=>({
 id:'m1',title:'Call',dealId:'d1',ownerId:'closer',start:iso(5),duration:60,notes:'',status:'Realizada',link:'',createdAt:iso(7),...x,
});
const msg=(x:Partial<Message>):Message=>({id:'x',dealId:'d1',channel:'Instagram',text:'',at:iso(10),direction:'in',status:'received',...x});

const estado=(x:Partial<State>):State=>({
 devolucoes:[],schemaVersion:2,ownerId:'dono',projects:['Mentoria'],projectDetails:{},funnels:[],experiments:[],feedback:[],
 contacts:[{id:'c1',name:'Fulano',company:'',email:'',phone:'',instagram:''}],
 members:[
  {id:'sdr',name:'Ana',email:'a@x.com',role:'SDR',active:true,allLeads:false,finance:false,export:false,projects:['Mentoria']},
  {id:'closer',name:'Bruno',email:'b@x.com',role:'Closer',active:true,allLeads:false,finance:false,export:false,projects:['Mentoria']},
 ],
 deals:[],tasks:[],meetings:[],sales:[],fees:[],messages:[],rules:[],logs:[],audit:[],lossReasons:[],
 teams:[],followups:[],followupNotices:[],followupDaily:{},operationMaps:{},
 learning:{tracks:[],lessons:[],progress:[],scripts:[],calls:[],onboarding:[],onboarded:[]},
 success:{alunos:[],etapas:[],provas:[]} as unknown as State['success'],
 settings:{name:'Nexo',timezone:'America/Sao_Paulo',workingStart:'09:00',workingEnd:'18:00',slaHours:4},
 integrations:{},...x,
} as State);

const venda=(x:Partial<VendaExterna>):VendaExterna=>({
 dealId:'d1',platform:'cakto',line:'MENTORIA',grossCents:500000,paidAt:iso(4),refundedAt:null,chargebackAt:null,...x,
});

test('a venda da plataforma credita o lead, e o valor digitado nao soma por cima',()=>{
 const s=estado({deals:[lead({stage:'won',wonAt:iso(5),value:999999})]});
 const m=calcular(s,[venda({})],periodo,AGORA);
 assert.equal(m.sdrs[0].valorGeradoCents,500000);
 assert.equal(m.closers[0].valorVendidoCents,500000);
});

test('sem venda vinculada, vale o valor digitado no lead',()=>{
 const s=estado({deals:[lead({stage:'won',wonAt:iso(5),value:250000})]});
 const m=calcular(s,[],periodo,AGORA);
 assert.equal(m.closers[0].valorVendidoCents,250000);
});

test(`venda paga depois de ${JANELA_CREDITO_DIAS} dias do fechamento nao credita ninguem`,()=>{
 const s=estado({deals:[lead({stage:'won',wonAt:iso(40),updatedAt:iso(40),value:0})]});
 const m=calcular(s,[venda({paidAt:iso(2)})],periodo,AGORA);
 assert.equal(m.closers[0].valorVendidoCents,0);
});

test('reembolso e chargeback estornam, e nao viram venda',()=>{
 const s=estado({deals:[lead({stage:'won',wonAt:iso(5)})]});
 const m=calcular(s,[venda({refundedAt:iso(2)})],periodo,AGORA);
 assert.equal(m.closers[0].valorVendidoCents,0);
 assert.equal(m.closers[0].reembolsos,1);
 assert.equal(m.closers[0].estornadoCents,500000);
});

test('temperatura so conta lead ja qualificado, e sem leitura aparece como sem leitura',()=>{
 const s=estado({deals:[
  lead({id:'a',stage:'booking',temperature:'quente'}),
  lead({id:'b',stage:'scheduled',temperature:'frio'}),
  lead({id:'c',stage:'booking'}),
  lead({id:'d',stage:'conversation',temperature:'quente'}),
 ]});
 const t=calcular(s,[],periodo,AGORA).sdrs[0].temperatura;
 assert.deepEqual(t,{frio:1,aquecido:0,quente:1});
});

test('no-show: call cancelada depois da hora conta, cancelada antes nao',()=>{
 const s=estado({
  deals:[lead({id:'a'}),lead({id:'b'})],
  meetings:[
   call({id:'m1',dealId:'a',status:'Cancelada',start:iso(3)}),
   call({id:'m2',dealId:'b',status:'Cancelada',start:iso(-2)}),
  ],
 });
 assert.equal(calcular(s,[],periodo,AGORA).sdrs[0].noShow,1);
});

test('call devolvida entra para o SDR com o motivo',()=>{
 const s=estado({
  deals:[lead({})],
  devolucoes:[
   {id:'1',at:iso(3),project:'Mentoria',dealId:'d1',sdrId:'sdr',closerId:'closer',motivo:'Fora do perfil'},
   {id:'2',at:iso(2),project:'Mentoria',dealId:'d1',sdrId:'sdr',closerId:'closer',motivo:'Fora do perfil'},
   {id:'3',at:iso(2),project:'Mentoria',dealId:'d1',sdrId:'sdr',closerId:'closer',motivo:'Sem orçamento'},
  ],
 });
 const sdr=calcular(s,[],periodo,AGORA).sdrs[0];
 assert.equal(sdr.devolvidas,3);
 assert.deepEqual(sdr.motivosDevolucao[0],{motivo:'Fora do perfil',n:2});
});

test('tempo ate a primeira resposta usa mediana, nao media',()=>{
 const s=estado({
  deals:[lead({id:'a'}),lead({id:'b'}),lead({id:'c'})],
  messages:[
   msg({id:'1',dealId:'a',at:iso(9),direction:'in'}),   msg({id:'2',dealId:'a',at:iso(9,1),direction:'out'}),
   msg({id:'3',dealId:'b',at:iso(8),direction:'in'}),   msg({id:'4',dealId:'b',at:iso(8,2),direction:'out'}),
   msg({id:'5',dealId:'c',at:iso(7),direction:'in'}),   msg({id:'6',dealId:'c',at:iso(7,48),direction:'out'}),
  ],
 });
 // 60, 120 e 2880 minutos: a mediana é 120, a média seria 1020.
 assert.equal(calcular(s,[],periodo,AGORA).sdrs[0].primeiraRespostaMin,120);
});

test('conversao do closer e sobre call feita, e o ticket medio sai do que vendeu',()=>{
 const s=estado({
  deals:[lead({id:'a',stage:'won',wonAt:iso(4),value:300000}),lead({id:'b',stage:'lost',updatedAt:iso(3),lossReason:'Preço'})],
  meetings:[call({id:'m1',dealId:'a',start:iso(5)}),call({id:'m2',dealId:'b',start:iso(4)})],
 });
 const c=calcular(s,[],periodo,AGORA).closers[0];
 assert.equal(c.callsFeitas,2);
 assert.equal(c.conversao,50);
 assert.equal(c.ticketMedioCents,300000);
 assert.deepEqual(c.motivosLoss[0],{motivo:'Preço',n:1});
});

test('FUP atrasado e so o que ja venceu',()=>{
 const s=estado({deals:[
  lead({id:'a',stage:'followup',followupAt:iso(1)}),
  lead({id:'b',stage:'followup',followupAt:iso(-3)}),
 ]});
 assert.equal(calcular(s,[],periodo,AGORA).closers[0].fupsAtrasados,1);
});

test('lead parado ignora ganho e perdido',()=>{
 const s=estado({deals:[
  lead({id:'a',updatedAt:iso(5)}),
  lead({id:'b',stage:'won',wonAt:iso(5),updatedAt:iso(5)}),
  lead({id:'c',updatedAt:iso(0)}),
 ]});
 const parados=calcular(s,[],periodo,AGORA).leadsParados;
 assert.equal(parados.length,1);
 assert.equal(parados[0].id,'a');
});

test('origem separa quem veio de compra low ticket',()=>{
 const s=estado({deals:[
  lead({id:'a',tags:['Cakto'],stage:'won',wonAt:iso(3),value:100000}),
  lead({id:'b',source:'Instagram'}),
 ]});
 const o=calcular(s,[],periodo,AGORA).origens;
 const compra=o.find(x=>x.origem==='Comprador low ticket');
 assert.ok(compra);
 assert.equal(compra.conversao,100);
});

test('comissao so existe quando a divisao esta preenchida',()=>{
 const base={deals:[lead({stage:'won',wonAt:iso(4),value:1000000})]};
 const semDivisao=calcular(estado(base),[],periodo,AGORA);
 assert.equal(semDivisao.comissoes.configurada,false);
 assert.equal(semDivisao.comissoes.linhas.length,0);

 const comDivisao=calcular(estado({...base,divisao:{sdrPercent:5,closerPercent:10,socios:[],rodizio:null,atualizadoEm:iso(1)}}),[],periodo,AGORA);
 assert.equal(comDivisao.comissoes.configurada,true);
 assert.equal(comDivisao.comissoes.linhas.find(l=>l.papel==='SDR')?.valorCents,50000);
 assert.equal(comDivisao.comissoes.linhas.find(l=>l.papel==='Closer')?.valorCents,100000);
});

test('comissao do closer desconta o que foi estornado',()=>{
 const s=estado({
  deals:[lead({id:'a',stage:'won',wonAt:iso(5)}),lead({id:'b',stage:'won',wonAt:iso(5)})],
  divisao:{sdrPercent:null,closerPercent:10,socios:[],rodizio:null,atualizadoEm:iso(1)},
 });
 const m=calcular(s,[venda({dealId:'a',grossCents:400000}),venda({dealId:'b',grossCents:400000,refundedAt:iso(1)})],periodo,AGORA);
 // Vendeu 4.000, estornou 4.000: base zero, comissão zero.
 assert.equal(m.closers[0].valorVendidoCents,400000);
 assert.equal(m.closers[0].estornadoCents,400000);
 assert.equal(m.comissoes.linhas.length,0);
});

test('o filtro de operacao isola de verdade',()=>{
 const s=estado({
  projects:['Mentoria','LTG'],
  deals:[lead({id:'a',project:'Mentoria',stage:'won',wonAt:iso(3),value:100000}),
         lead({id:'b',project:'LTG',stage:'won',wonAt:iso(3),value:900000})],
 });
 const m=calcular(s,[],{...periodo,operacao:'Mentoria'},AGORA);
 assert.equal(m.totais.wins,1);
 assert.equal(m.totais.valorCents,100000);
});

test('fora do periodo nao entra',()=>{
 const s=estado({deals:[lead({stage:'won',wonAt:iso(90),createdAt:iso(95),updatedAt:iso(90),value:500000})]});
 const m=calcular(s,[],periodo,AGORA);
 assert.equal(m.totais.wins,0);
 assert.equal(m.funil.leads,0);
});

test('lead que nasceu vendido conta como dinheiro, nunca como conversao',()=>{
 const s=estado({deals:[
  // veio de compra: entra ganho, sem closer
  lead({id:'a',tags:['Cakto'],stage:'won',wonAt:iso(3),closerId:'',value:100000}),
  // trabalhado de verdade: call e closer
  lead({id:'b',stage:'won',wonAt:iso(3),value:200000}),
  lead({id:'c',stage:'lost',updatedAt:iso(3)}),
 ]});
 const m=calcular(s,[],periodo,AGORA);
 assert.equal(m.totais.wins,1,'so o fechamento da equipe');
 assert.equal(m.totais.vendasImportadas,1);
 assert.equal(m.totais.valorCents,200000,'o total da equipe nao soma a compra direta');
 assert.equal(m.totais.valorImportadoCents,100000);
 assert.equal(m.funil.leads,2,'quem chegou comprado fica fora do funil');
 const compra=m.origens.find(o=>o.origem==='Comprador low ticket');
 assert.equal(compra?.conversao,0,'sem lead trabalhado nessa origem, conversao e zero e nao 100%');
 assert.equal(compra?.importados,1);
});

test('fechamento feito na mao conta pela data da venda, porque wonAt nao e gravado',()=>{
 // Reproduz o que a tela faz: o lead vai para "won" e a venda carrega a data.
 const ganho=lead({id:'a',stage:'won',closerId:'closer',sdrId:'sdr'});
 delete (ganho as {wonAt?:string}).wonAt;
 const s=estado({
  deals:[ganho],
  sales:[{id:'v1',dealId:'a',gross:500000,amount:500000,status:'Ativa',createdAt:iso(3)} as unknown as State['sales'][number]],
 });
 const m=calcular(s,[],periodo,AGORA);
 assert.equal(m.closers[0].wins,1,'sem isto, todo WIN manual some da metrica');
 assert.equal(m.sdrs[0].wins,1);
 assert.equal(m.totais.wins,1);
});

test('venda cancelada nao vale como data de fechamento',()=>{
 const ganho=lead({id:'a',stage:'won'});
 delete (ganho as {wonAt?:string}).wonAt;
 const s=estado({
  deals:[ganho],
  sales:[{id:'v1',dealId:'a',gross:500000,amount:500000,status:'Cancelada',createdAt:iso(3)} as unknown as State['sales'][number]],
 });
 assert.equal(calcular(s,[],periodo,AGORA).totais.wins,0);
});
