// O rodízio tira lead da mão de alguém. Então o que está testado aqui é quando
// ele NÃO deve girar, que é onde o estrago mora.
import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularRodizio,aplicarRodizio,ultimoToque,dentroDoExpediente,RODIZIO_PADRAO} from '../lib/rodizio';
import type {Deal,State} from '../lib/crm';

const AGORA=Date.parse('2026-11-18T15:00:00-03:00'); // quarta, 15h de Brasília
const min=(n:number)=>new Date(AGORA-n*60_000).toISOString();

const lead=(x:Partial<Deal>):Deal=>({
 id:'d1',contactId:'c1',stage:'conversation',source:'Instagram',project:'Mentoria',product:'',campaign:'',
 ownerId:'ana',sdrId:'ana',closerId:'',value:0,tags:[],notes:'',createdAt:min(60),updatedAt:min(60),
 atribuidoEm:min(60),history:[],attachments:[],fields:{},...x,
});

const pessoa=(id:string,role:'SDR'|'Closer'='SDR')=>({id,name:id,email:`${id}@x.com`,role,active:true,allLeads:false,finance:false,export:false,projects:['Mentoria']});

const estado=(x:Partial<State>={}):State=>({
 rodizioLeads:{ativo:true,minutos:15},devolucoes:[],schemaVersion:2,ownerId:'dono',projects:['Mentoria'],
 projectDetails:{},funnels:[],experiments:[],feedback:[],contacts:[],
 members:[pessoa('ana'),pessoa('bruno'),pessoa('caio','Closer')],
 deals:[lead({})],tasks:[],meetings:[],sales:[],fees:[],messages:[],rules:[],logs:[],audit:[],lossReasons:[],
 teams:[],followups:[],followupNotices:[],followupDaily:{},operationMaps:{},
 learning:{tracks:[],lessons:[],progress:[],scripts:[],calls:[],onboarding:[],onboarded:[]},
 success:{alunos:[],etapas:[],provas:[]} as unknown as State['success'],
 settings:{name:'Nexo',timezone:'America/Sao_Paulo',workingStart:'09:00',workingEnd:'18:00',slaHours:4},
 integrations:{},...x,
} as State);

const liga={ativo:true,minutos:15};

test('nasce desligado, e desligado não gira nada',()=>{
 assert.equal(RODIZIO_PADRAO.ativo,false);
 assert.equal(calcularRodizio(estado(),RODIZIO_PADRAO,AGORA).length,0);
});

test('lead parado além do tempo passa para o próximo da fila',()=>{
 const p=calcularRodizio(estado(),liga,AGORA);
 assert.equal(p.length,1);
 assert.equal(p[0].de,'ana');
 assert.equal(p[0].para,'bruno');
 assert.equal(p[0].minutosParado,60);
});

test('lead tocado há pouco não gira',()=>{
 const s=estado({deals:[lead({atribuidoEm:min(60),history:[{id:'h',at:min(3),actor:'ana',text:'Falei com ele'}]})]});
 assert.equal(calcularRodizio(s,liga,AGORA).length,0);
});

test('mensagem enviada conta como toque; mensagem recebida não',()=>{
 const enviada=estado({messages:[{id:'m',dealId:'d1',channel:'Instagram',text:'',at:min(2),direction:'out',status:'received'}]});
 assert.equal(calcularRodizio(enviada,liga,AGORA).length,0);
 const recebida=estado({messages:[{id:'m',dealId:'d1',channel:'Instagram',text:'',at:min(2),direction:'in',status:'received'}]});
 assert.equal(calcularRodizio(recebida,liga,AGORA).length,1,'lead falando sozinho é justamente o que tem de girar');
});

test('registro da automação não segura o lead',()=>{
 const s=estado({deals:[lead({history:[{id:'h',at:min(1),actor:'cron',text:'Rodízio: …'}]})]});
 assert.equal(calcularRodizio(s,liga,AGORA).length,1);
});

test('ganho e perdido não giram',()=>{
 for (const stage of ['won','lost'] as const) {
  assert.equal(calcularRodizio(estado({deals:[lead({stage})]}),liga,AGORA).length,0,stage);
 }
});

test('com uma pessoa só na operação não há para quem passar',()=>{
 const s=estado({members:[pessoa('ana')]});
 assert.equal(calcularRodizio(s,liga,AGORA).length,0);
});

test('fora do expediente configurado, ninguém gira',()=>{
 const divisao={sdrPercent:null,closerPercent:null,socios:[],rodizio:{inicio:'09:00',fim:'18:00',dias:[1,2,3,4,5]},atualizadoEm:null};
 const s=estado({divisao});
 assert.equal(dentroDoExpediente(s,AGORA),true,'quarta 15h está dentro');
 const noite=Date.parse('2026-11-18T22:00:00-03:00');
 assert.equal(dentroDoExpediente(s,noite),false);
 assert.equal(calcularRodizio(s,liga,noite).length,0);
 const domingo=Date.parse('2026-11-22T15:00:00-03:00');
 assert.equal(calcularRodizio(s,liga,domingo).length,0,'sábado e domingo fora da lista de dias');
});

test('aplicar reinicia o relógio do lead, senão ele roda a equipe inteira',()=>{
 const s=estado();
 const p=calcularRodizio(s,liga,AGORA);
 const depois=aplicarRodizio(s,p,AGORA);
 const d=depois.deals[0];
 assert.equal(d.ownerId,'bruno');
 assert.equal(d.atribuidoEm,new Date(AGORA).toISOString());
 assert.match(d.history[0].text,/Rodízio: 60 min sem contato/);
 assert.equal(calcularRodizio(depois,liga,AGORA).length,0,'logo depois da troca não pode girar de novo');
});

test('a volta fecha o ciclo: do último da fila volta para o primeiro',()=>{
 const s=estado({deals:[lead({ownerId:'caio'})]});
 assert.equal(calcularRodizio(s,liga,AGORA)[0].para,'ana');
});

test('dono que saiu da equipe devolve o lead para alguém',()=>{
 const s=estado({deals:[lead({ownerId:'fantasma'})]});
 const p=calcularRodizio(s,liga,AGORA);
 assert.equal(p.length,1);
 assert.equal(p[0].para,'ana');
});

test('o toque mais recente é o que vale',()=>{
 const s=estado({deals:[lead({atribuidoEm:min(60),history:[{id:'h',at:min(50),actor:'ana',text:'nota'}]})]});
 assert.equal(Math.round((AGORA-ultimoToque(s.deals[0],s))/60000),50);
});
