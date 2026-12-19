import test from 'node:test';
import assert from 'node:assert/strict';
import {ingestEvent} from '../lib/inbound';
import {mutateState} from '../lib/commands';
import {emptyState,visibleState} from '../lib/crm';
import type {Actor,State} from '../lib/crm';

const dono = {userId: 'dono', displayName: 'Guilherme', email: 'g@x.com'};
const actor: Actor = {isOwner: true, projects: ['Meu projeto'], id: 'dono', name: 'Guilherme',
  role: 'Administrador', allLeads: true, finance: true, export: true};

const dm = (s: State, i = 0, texto = 'oi, quero saber da mentoria') =>
  ingestEvent(s, {eventId: `e${i}-${texto.length}`, channel: 'Instagram', externalContactId: `ig${i}`,
    instagram: `pessoa${i}`, message: texto}).state;

test('DM do Instagram não cria contato nem lead',()=>{
 const s=dm(emptyState(dono));
 assert.equal(s.deals.length,0,'nenhuma oportunidade');
 assert.equal(s.contacts.length,0,'nenhum contato');
 assert.equal(s.messages.length,0,'nada na conversa de lead');
 assert.equal(s.dms?.length,1,'a conversa está na caixa de entrada');
 assert.equal(s.dms![0].mensagens.length,1);
 assert.equal(s.dms![0].instagram,'pessoa0');
 assert.equal(s.dms![0].dealId,undefined);
});

test('mensagens seguintes entram na mesma conversa, sem duplicar',()=>{
 let s=dm(emptyState(dono));
 s=dm(s,0,'me responde?');
 assert.equal(s.dms?.length,1);
 assert.equal(s.dms![0].mensagens.length,2);
 // Reentrega do mesmo evento não duplica.
 const antes=s.dms![0].mensagens.length;
 s=ingestEvent(s,{eventId:'e0-27',channel:'Instagram',externalContactId:'ig0',message:'oi, quero saber da mentoria'}).state;
 assert.equal(s.dms![0].mensagens.length,antes);
});

test('cadastrar lead cria contato e oportunidade e leva a conversa junto',()=>{
 let s=dm(emptyState(dono));
 s=dm(s,0,'ainda tá aberto?');
 s=mutateState(s,{type:'dm.cadastrarLead',payload:{dmId:s.dms![0].id}},actor);
 assert.equal(s.deals.length,1);
 assert.equal(s.contacts.length,1);
 assert.equal(s.deals[0].stage,'conversation');
 assert.equal(s.deals[0].source,'Instagram');
 assert.equal(s.contacts[0].instagram,'pessoa0');
 // As duas mensagens migraram para a ficha e a caixa de entrada esvaziou.
 assert.equal(s.messages.filter(m=>m.dealId===s.deals[0].id).length,2);
 assert.equal(s.dms![0].mensagens.length,0);
 assert.equal(s.dms![0].dealId,s.deals[0].id);
 // E o contato guarda o id externo, para a próxima mensagem achar o caminho.
 assert.equal(s.contacts[0].externalIds?.Instagram,'ig0');
});

test('depois de cadastrado, mensagem nova vai para a ficha do lead',()=>{
 let s=dm(emptyState(dono));
 s=mutateState(s,{type:'dm.cadastrarLead',payload:{dmId:s.dms![0].id}},actor);
 const dealId=s.deals[0].id;
 s=dm(s,0,'bom dia');
 assert.equal(s.deals.length,1,'não cria um segundo lead');
 assert.equal(s.messages.filter(m=>m.dealId===dealId).length,2);
 assert.equal(s.dms![0].mensagens.length,0,'a caixa de entrada não recebe de volta');
});

test('cadastrar duas vezes é recusado',()=>{
 let s=dm(emptyState(dono));
 s=mutateState(s,{type:'dm.cadastrarLead',payload:{dmId:s.dms![0].id}},actor);
 assert.throws(()=>mutateState(s,{type:'dm.cadastrarLead',payload:{dmId:s.dms![0].id}},actor),/já virou lead/);
});

test('a caixa de entrada é da operação: quem não tem acesso não vê',()=>{
 const s=dm(emptyState(dono));
 const deFora:Actor={...actor,isOwner:false,role:'SDR',projects:['Outra operação']};
 assert.equal(visibleState(s,deFora).dms?.length,0);
 const dentro:Actor={...actor,isOwner:false,role:'SDR',projects:['Meu projeto']};
 assert.equal(visibleState(s,dentro).dms?.length,1);
 // Editor cuida de conteúdo e não tem tela de lead: também não vê DM.
 const editor:Actor={...actor,isOwner:false,role:'Editor',projects:['Meu projeto']};
 assert.equal(visibleState(s,editor).dms?.length,0);
});
