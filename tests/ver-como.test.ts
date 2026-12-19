import test from 'node:test';
import assert from 'node:assert/strict';
import {actorSimulado,papelPedido,verComoLigado,COOKIE_VER_COMO} from '../lib/ver-como';
import type {Actor,Member,State} from '../lib/crm';

const pedido = (cookie: string) => papelPedido(new Request('https://x/', {headers: {cookie}}));

const admin: Actor = {isOwner: true, projects: ['Mentoria AdsBorba'], id: 'dono', name: 'Guilherme',
  role: 'Administrador', allLeads: true, finance: true, export: true};

const equipe: Member[] = [
  {id: 'dono', name: 'Guilherme', email: 'g@x.com', role: 'Administrador', active: true, allLeads: true, finance: true, export: true, projects: ['Mentoria AdsBorba']},
  {id: 'caio', name: 'Caio', email: 'c@x.com', role: 'Administrador', funcao: 'Closer', active: true, allLeads: true, finance: true, export: true, projects: ['Mentoria AdsBorba']},
  {id: 'kaio', name: 'Kaio', email: 'k@x.com', role: 'Administrador', funcao: 'SDR', active: true, allLeads: true, finance: true, export: true, projects: ['Mentoria AdsBorba']},
];

test('só SDR e Closer passam pelo cookie; o resto é ignorado',()=>{
 assert.equal(pedido(`${COOKIE_VER_COMO}=SDR`),'SDR');
 assert.equal(pedido(`outro=1; ${COOKIE_VER_COMO}=Closer; mais=2`),'Closer');
 // Tentar virar Administrador ou inventar papel não leva a lugar nenhum.
 assert.equal(pedido(`${COOKIE_VER_COMO}=Administrador`),null);
 assert.equal(pedido(`${COOKIE_VER_COMO}=admin`),null);
 assert.equal(pedido(`${COOKIE_VER_COMO}=`),null);
 assert.equal(pedido('nada=1'),null);
});

test('a simulação só tira acesso, nunca acrescenta',()=>{
 const sdr=actorSimulado(admin,'SDR',equipe,['Mentoria AdsBorba']);
 assert.equal(sdr.isOwner,false);
 assert.equal(sdr.role,'SDR');
 assert.equal(sdr.allLeads,false);
 assert.equal(sdr.finance,false);
 assert.equal(sdr.export,false);
});

test('a identidade é de quem exerce a função, mesmo que ela seja Administradora',()=>{
 // Caio e Kaio continuam Admin no cadastro; o que se quer ver é a tela do
 // papel, e os leads de quem o exerce.
 assert.equal(actorSimulado(admin,'SDR',equipe,['Mentoria AdsBorba']).id,'kaio');
 assert.equal(actorSimulado(admin,'Closer',equipe,['Mentoria AdsBorba']).id,'caio');
 // Sem ninguém naquela função, a identidade é a de quem está olhando.
 assert.equal(actorSimulado(admin,'Closer',[equipe[0]],['Mentoria AdsBorba']).id,'dono');
});

test('sem operação liberada a simulação cai na operação do workspace',()=>{
 const semProjeto:Member[]=[{...equipe[2],projects:[]}];
 assert.deepEqual(actorSimulado(admin,'SDR',semProjeto,['Mentoria AdsBorba']).projects,['Mentoria AdsBorba']);
});

test('o interruptor da Administração desliga a simulação',()=>{
 const estado=(verComo?:boolean)=>({settings:{verComo}} as unknown as State);
 assert.equal(verComoLigado(estado(undefined)),true); // nunca configurado: ligado
 assert.equal(verComoLigado(estado(true)),true);
 assert.equal(verComoLigado(estado(false)),false);
});
