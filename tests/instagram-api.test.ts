// O Instagram com a Graph de mentira: o que tem de valer no instante em que o
// token entrar no cofre, e o que NÃO pode acontecer enquanto ele não entra.
import test from 'node:test';
import assert from 'node:assert/strict';
import {janela,nomeDoContato,JANELA_HORAS} from '../lib/integracoes/instagram-api';
import {resolverNomes,pendentes,igsidDo,PROVISORIO} from '../lib/integracoes/instagram-nomes';
import type {Contact,State} from '../lib/crm';

const AGORA=Date.parse('2026-11-18T18:00:00-03:00');
const horasAtras=(h:number)=>new Date(AGORA-h*3600000).toISOString();

// --- janela de 24h ---------------------------------------------------------
test('a janela abre com a mensagem do cliente e fecha em 24h',()=>{
 const j=janela(horasAtras(2),AGORA);
 assert.equal(j.aberta,true);
 if(j.aberta){
  assert.equal(j.minutosRestantes,22*60);
  assert.equal(j.fecha,new Date(AGORA+22*3600000).toISOString());
 }
});

test(`passadas as ${JANELA_HORAS}h, a janela fecha`,()=>{
 const j=janela(horasAtras(25),AGORA);
 assert.equal(j.aberta,false);
 if(!j.aberta)assert.equal(j.motivo,'passou de 24h');
});

test('o limite exato já conta como fechado',()=>{
 assert.equal(janela(horasAtras(24),AGORA).aberta,false,'em cima da hora a Meta já recusa');
 assert.equal(janela(horasAtras(23.99),AGORA).aberta,true);
});

test('sem mensagem do cliente não há janela',()=>{
 for (const v of [null,undefined,'','data-ruim']) {
  const j=janela(v as string|null,AGORA);
  assert.equal(j.aberta,false);
  if(!j.aberta)assert.equal(j.motivo,'sem mensagem do cliente');
 }
});

// --- nome do contato -------------------------------------------------------
test('o @ ganha do nome, e sem os dois sobra o provisório',()=>{
 assert.equal(nomeDoContato({igsid:'1784',username:'adsborba',nome:'Guilherme'}),'@adsborba');
 assert.equal(nomeDoContato({igsid:'1784',username:null,nome:'Dono'}),'Dono');
 assert.match(nomeDoContato({igsid:'1784999',username:null,nome:null}),PROVISORIO);
});

// --- resolução em lote -----------------------------------------------------
const contato=(x:Partial<Contact>):Contact=>({id:'c1',name:'Contato Instagram · 178412345',company:'',email:'',phone:'',instagram:'',externalIds:{Instagram:'17841400000:178412345'},...x});

const estado=(contatos:Contact[]):State=>({
 rodizioLeads:{ativo:false,minutos:15},devolucoes:[],schemaVersion:2,ownerId:'dono',projects:['Mentoria'],
 projectDetails:{},funnels:[],experiments:[],feedback:[],contacts:contatos,
 members:[],deals:[],tasks:[],meetings:[],sales:[],fees:[],messages:[],rules:[],logs:[],audit:[],lossReasons:[],
 teams:[],followups:[],followupNotices:[],followupDaily:{},operationMaps:{},
 learning:{tracks:[],lessons:[],progress:[],scripts:[],calls:[],onboarding:[],onboarded:[]},
 success:{alunos:[],etapas:[],provas:[]} as unknown as State['success'],
 settings:{name:'Nexo',timezone:'America/Sao_Paulo',workingStart:'09:00',workingEnd:'18:00',slaHours:4},
 integrations:{},
} as State);

test('o IGSID sai do formato conta:igsid',()=>{
 assert.equal(igsidDo(contato({})),'178412345');
 assert.equal(igsidDo(contato({externalIds:{Instagram:'178412345'}})),'178412345');
 assert.equal(igsidDo(contato({externalIds:{}})),null);
});

test('só o nome provisório entra na fila: nome de gente não é sobrescrito',()=>{
 const s=estado([
  contato({id:'a'}),
  contato({id:'b',name:'@jafoiresolvido'}),
  contato({id:'c',name:'Fulano que alguém digitou'}),
 ]);
 const fila=pendentes(s);
 assert.equal(fila.length,1);
 assert.equal(fila[0].id,'a');
});

test('com token, o provisório vira @ e preenche o campo instagram',async()=>{
 process.env.INSTAGRAM_SYSTEM_TOKEN='token-de-mentira';
 const s=estado([contato({id:'a'})]);
 const {resultado}=await resolverNomes(s,25,async(igsid)=>({igsid,username:'adsborba',nome:'Guilherme'}));
 assert.equal(resultado.resolvidos,1);
 assert.equal(s.contacts[0].name,'@adsborba');
 assert.equal(s.contacts[0].instagram,'@adsborba');
});

test('a Graph falhando não estraga o contato',async()=>{
 process.env.INSTAGRAM_SYSTEM_TOKEN='token-de-mentira';
 const s=estado([contato({id:'a'})]);
 const antes=s.contacts[0].name;
 const {resultado}=await resolverNomes(s,25,async()=>({erro:'rate limit'}));
 assert.equal(resultado.resolvidos,0);
 assert.equal(resultado.falharam,1);
 assert.equal(s.contacts[0].name,antes,'nome provisório continua, para tentar de novo depois');
});

test('o lote respeita o limite por rodada',async()=>{
 process.env.INSTAGRAM_SYSTEM_TOKEN='token-de-mentira';
 const muitos=Array.from({length:40},(_,i)=>contato({id:`c${i}`,externalIds:{Instagram:`17841400000:1784${i}`}}));
 const s=estado(muitos);
 let chamadas=0;
 const {resultado}=await resolverNomes(s,25,async(igsid)=>{chamadas++;return {igsid,username:`u${igsid}`,nome:null};});
 assert.equal(chamadas,25,'não pode varrer os 40 de uma vez e queimar a cota');
 assert.equal(resultado.pendentes,40);
 assert.equal(resultado.resolvidos,25);
});
