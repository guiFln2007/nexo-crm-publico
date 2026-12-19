import test from 'node:test';
import assert from 'node:assert/strict';
import {horariosLivres,instante,diaEmBrasilia,rotuloDoHorario} from '../lib/agenda';
import {mutateState} from '../lib/commands';
import {emptyState,visibleState} from '../lib/crm';
import type {Actor,State} from '../lib/crm';

const dono = {userId: 'dono', displayName: 'Guilherme', email: 'g@x.com'};
const actor: Actor = {isOwner: true, projects: ['Meu projeto'], id: 'dono', name: 'Guilherme',
  role: 'Administrador', allLeads: true, finance: true, export: true};

// Quarta-feira, 18/11/2026, 08:00 em Brasília (11:00 UTC).
const QUARTA = new Date('2026-11-18T11:00:00Z');

function comJanela(dia: number, inicio: string, fim: string): State {
  let s = emptyState(dono);
  s = mutateState(s, {type: 'disponibilidade.save', payload: {memberId: 'dono', dia, inicio, fim}}, actor);
  return s;
}

test('o dia e o dia da semana saem do fuso de Brasília',()=>{
 // 19/11 às 01:00 UTC ainda é 18/11 (quarta) aqui.
 assert.deepEqual(diaEmBrasilia(new Date('2026-11-19T01:00:00Z')),{data:'2026-11-18',dia:3});
 assert.deepEqual(diaEmBrasilia(new Date('2026-11-19T12:00:00Z')),{data:'2026-11-19',dia:4});
});

test('09:00 em Brasília é 12:00 UTC, e não o que o relógio do servidor disser',()=>{
 assert.equal(new Date(instante('2026-11-18','09:00')).toISOString(),'2026-11-18T12:00:00.000Z');
 assert.equal(new Date(instante('2026-07-15','14:30')).toISOString(),'2026-07-15T17:30:00.000Z');
});

test('sem janela cadastrada não há horário livre',()=>{
 assert.deepEqual(horariosLivres(emptyState(dono),'dono',45,{agora:QUARTA}),[]);
});

test('a janela vira horários de ponta a ponta, sem passar do fim',()=>{
 const s=comJanela(3,'09:00','12:00'); // quarta
 const livres=horariosLivres(s,'dono',45,{agora:QUARTA,dias:1});
 // 09:00, 09:45, 10:30, 11:15 cabem; 12:00 não.
 assert.equal(livres.length,4);
 assert.equal(new Date(livres[0].inicio).toISOString(),'2026-11-18T12:00:00.000Z');
 assert.equal(new Date(livres.at(-1)!.inicio).toISOString(),'2026-11-18T14:15:00.000Z');
});

test('horário que já passou não é oferecido',()=>{
 const s=comJanela(3,'09:00','12:00');
 // Agora são 10:00 em Brasília: só 10:30 e 11:15 sobram.
 const livres=horariosLivres(s,'dono',45,{agora:new Date('2026-11-18T13:00:00Z'),dias:1});
 assert.equal(livres.length,2);
 assert.equal(new Date(livres[0].inicio).toISOString(),'2026-11-18T13:30:00.000Z');
});

test('call já agendada tira o horário da lista',()=>{
 const s=comJanela(3,'09:00','12:00');
 s.meetings.push({id:'m1',createdAt:'',title:'Call',dealId:'d',ownerId:'dono',
   start:'2026-11-18T12:00:00.000Z',duration:45,notes:'',status:'Agendada',link:''});
 const livres=horariosLivres(s,'dono',45,{agora:QUARTA,dias:1});
 assert.equal(livres.length,3);
 assert.ok(!livres.some(h=>h.inicio==='2026-11-18T12:00:00.000Z'));
 // Call cancelada não bloqueia nada.
 s.meetings[0].status='Cancelada';
 assert.equal(horariosLivres(s,'dono',45,{agora:QUARTA,dias:1}).length,4);
});

test('a janela se repete toda semana',()=>{
 const s=comJanela(3,'09:00','10:30'); // quarta, 2 horários
 const livres=horariosLivres(s,'dono',45,{agora:QUARTA,dias:14});
 assert.equal(livres.length,4,'duas quartas na janela de 14 dias');
 assert.equal(livres[2].dia,'2026-11-25');
});

test('janela encostando na outra é recusada',()=>{
 const s=comJanela(3,'09:00','12:00');
 assert.throws(()=>mutateState(s,{type:'disponibilidade.save',payload:{memberId:'dono',dia:3,inicio:'11:00',fim:'13:00'}},actor),/encosta/);
 // Em outro dia, ou sem encostar, passa.
 assert.doesNotThrow(()=>mutateState(s,{type:'disponibilidade.save',payload:{memberId:'dono',dia:4,inicio:'11:00',fim:'13:00'}},actor));
 assert.doesNotThrow(()=>mutateState(s,{type:'disponibilidade.save',payload:{memberId:'dono',dia:3,inicio:'12:00',fim:'14:00'}},actor));
});

test('horário inválido e fim antes do início são recusados',()=>{
 const s=emptyState(dono);
 assert.throws(()=>mutateState(s,{type:'disponibilidade.save',payload:{memberId:'dono',dia:3,inicio:'9h',fim:'12:00'}},actor),/Horário inválido/);
 assert.throws(()=>mutateState(s,{type:'disponibilidade.save',payload:{memberId:'dono',dia:3,inicio:'12:00',fim:'09:00'}},actor),/depois do início/);
});

test('o rótulo mostra o horário de Brasília',()=>{
 assert.match(rotuloDoHorario('2026-11-18T12:00:00.000Z'),/18\/11 · 09:00/);
});

// --- A ocupação que o servidor publica ---------------------------------------
// `meetings` só traz as calls dos leads que a pessoa enxerga. Se o cálculo de
// horário livre dependesse só disso, o SDR ofereceria horário já tomado e o
// servidor recusaria na hora de confirmar.

const sdr: Actor = {isOwner: false, projects: ['Meu projeto'], id: 'sdr', name: 'Kaio',
  role: 'SDR', allLeads: false, finance: false, export: false};

function comCallMarcada(): State {
  let s = comJanela(3, '09:00', '12:00');
  s.members.push({id:'closer',name:'Caio',email:'',role:'Closer',funcao:'Closer',active:true,
    allLeads:false,finance:false,export:false,projects:['Meu projeto']});
  s.contacts.push({id:'c1',project:'Meu projeto',name:'Lead do colega',company:'',email:'',phone:'',instagram:''});
  s.deals.push({id:'d1',contactId:'c1',stage:'conversation',source:'Instagram',project:'Meu projeto',
    product:'',campaign:'',ownerId:'outro',sdrId:'outro',closerId:'closer',value:0,tags:[],notes:'',
    createdAt:'2026-11-17T12:00:00Z',updatedAt:'2026-11-17T12:00:00Z',history:[],attachments:[],fields:{}});
  s.meetings.push({id:'m1',title:'Call',dealId:'d1',ownerId:'dono',start:'2026-11-18T12:00:00.000Z',
    duration:45,notes:'',status:'Agendada',link:''});
  return s;
}

test('a ocupação mostra o bloco de tempo e esconde o lead',()=>{
 const visivel = visibleState(comCallMarcada(), sdr);
 assert.equal(visivel.ocupacao?.length, 1);
 const bloco = visivel.ocupacao![0];
 assert.deepEqual(Object.keys(bloco).sort(), ['duration','ownerId','start']);
 assert.equal(bloco.ownerId, 'dono');
 assert.equal(bloco.duration, 45);
});

test('horário já ocupado some mesmo quando a call é de um lead que o SDR não edita',()=>{
 const visivel = visibleState(comCallMarcada(), sdr);
 // 12:00 UTC é 09:00 em Brasília: é justo o primeiro horário da janela.
 const livres = horariosLivres(visivel, 'dono', 45, {agora: QUARTA});
 assert.equal(livres.some(h => h.inicio === '2026-11-18T12:00:00.000Z'), false, 'o horário tomado não pode aparecer');
 assert.equal(livres[0].inicio, '2026-11-18T12:45:00.000Z', 'o seguinte continua livre');
});

test('sem ocupação publicada o cálculo cai nas reuniões do próprio estado',()=>{
 // É o caminho de quem lê o estado cru (teste, script, cron): nada de ocupacao.
 const cru = comCallMarcada();
 assert.equal(cru.ocupacao, undefined);
 const livres = horariosLivres(cru, 'dono', 45, {agora: QUARTA});
 assert.equal(livres.some(h => h.inicio === '2026-11-18T12:00:00.000Z'), false);
});

test('o horário escolhido vai para o servidor como instante, sem reinterpretação',()=>{
 // O seletor manda `h.inicio` inteiro. Reler e formatar tem de devolver o
 // mesmo relógio de Brasília — foi onde o corte em 16 caracteres errava 3h.
 const livres = horariosLivres(comJanela(3, '14:00', '15:00'), 'dono', 45, {agora: QUARTA});
 assert.equal(rotuloDoHorario(livres[0].inicio), 'qua, 18/11 · 14:00');
 assert.equal(new Date(livres[0].inicio).toISOString(), livres[0].inicio);
});
