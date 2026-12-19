import test from 'node:test';
import assert from 'node:assert/strict';
import {mutateState} from '../lib/commands';
import {emptyState,visibleState,naLixeira} from '../lib/crm';
import {calcular} from '../lib/metricas';
import type {Actor,State} from '../lib/crm';

const dono={userId:'dono',displayName:'Guilherme',email:'g@x.com'};
const admin:Actor={isOwner:true,projects:['Meu projeto'],id:'dono',name:'Guilherme',
  role:'Administrador',allLeads:true,finance:true,export:true};

function base(){
 let s=emptyState(dono);
 s.members.push({id:'sdr',name:'Kaio',email:'k@x.com',role:'SDR',active:true,
   allLeads:false,finance:false,export:false,projects:['Meu projeto']});
 s=mutateState(s,{type:'lead.save',payload:{name:'Fulano',phone:'11999999999',
   project:'Meu projeto',ownerId:'sdr',source:'Instagram',value:300000}},admin);
 return {s,id:s.deals[0].id};
}
const sdr:Actor={isOwner:false,projects:['Meu projeto'],id:'sdr',name:'Kaio',
  role:'SDR',allLeads:false,finance:false,export:false};
const apply=(s:State,type:string,payload:Record<string,unknown>,actor=admin)=>
 mutateState(s,{type,payload},actor);

test('remover guarda a etapa e tira o lead do quadro',()=>{
 let {s,id}=base();
 s=apply(s,'lead.move',{dealId:id,stage:'booking'});
 s=apply(s,'lead.lixeira',{dealId:id},sdr);
 const d=s.deals[0];
 assert.equal(naLixeira(d),true);
 assert.equal(d.stageAntes,'booking','a etapa de antes fica guardada');
 assert.equal(d.deletedBy,'sdr','fica registrado quem removeu');
 // O lead continua no documento, mas sai de `deals` para quem lê a tela.
 const visivel=visibleState(s,admin);
 assert.equal(visivel.deals.length,0);
 assert.equal(visivel.lixeira?.length,1);
});

test('restaurar devolve para a mesma etapa',()=>{
 let {s,id}=base();
 s=apply(s,'lead.move',{dealId:id,stage:'callDone'});
 s=apply(s,'lead.lixeira',{dealId:id});
 s=apply(s,'lead.restaurar',{dealId:id});
 const d=s.deals[0];
 assert.equal(naLixeira(d),false);
 assert.equal(d.stage,'callDone');
 assert.equal(d.stageAntes,undefined,'o rascunho da etapa é limpo');
 assert.equal(visibleState(s,admin).deals.length,1);
});

test('lead na lixeira não entra nas métricas',()=>{
 const {s,id}=base();
 const antes=calcular(s,[],{de:'2020-01-01',ate:'2030-01-01',operacao:''});
 const depois=calcular(apply(s,'lead.lixeira',{dealId:id}),[],{de:'2020-01-01',ate:'2030-01-01',operacao:''});
 assert.ok(antes.funil.leads>0,'o lead contava antes');
 assert.equal(depois.funil.leads,antes.funil.leads-1,'e deixa de contar depois');
});

test('lead com venda ativa não pode ir para a lixeira',()=>{
 let {s,id}=base();
 s=apply(s,'call.resultado',{dealId:id,resultado:'won',motivo:'Entendeu o método',resumo:'x',valor:459000});
 s=apply(s,'venda.registrar',{dealId:id,gross:300000,method:'Pix',
   due:new Date().toISOString().slice(0,10),installments:1});
 assert.throws(()=>apply(s,'lead.lixeira',{dealId:id}),/venda registrada/i);
});

test('nenhum comando normal mexe em lead que está na lixeira',()=>{
 let {s,id}=base();
 s=apply(s,'lead.lixeira',{dealId:id});
 assert.throws(()=>apply(s,'lead.move',{dealId:id,stage:'callDone'}),/lixeira/i);
 assert.throws(()=>apply(s,'lead.note',{dealId:id,text:'oi'}),/lixeira/i);
 assert.throws(()=>apply(s,'lead.lixeira',{dealId:id}),/já está na lixeira/i);
});

test('apagar de vez é só do dono e leva o que era do lead junto',()=>{
 let {s,id}=base();
 s=apply(s,'task.save',{dealId:id,title:'Ligar',due:new Date(Date.now()+86400000).toISOString(),
   ownerIds:['dono'],project:'Meu projeto',priority:'Média'});
 s=apply(s,'lead.lixeira',{dealId:id});
 assert.throws(()=>apply(s,'lead.apagar',{dealId:id},sdr),/proprietário/i);
 const contatos=s.contacts.length;
 s=apply(s,'lead.apagar',{dealId:id});
 assert.equal(s.deals.length,0);
 assert.equal(s.tasks.filter(t=>t.dealId===id).length,0,'a tarefa some junto');
 assert.equal(s.contacts.length,contatos-1,'o contato sem outra oportunidade some junto');
 assert.ok(s.audit.some(a=>a.text.includes('apagado definitivamente')));
});

test('só dá para apagar o que está na lixeira',()=>{
 const {s,id}=base();
 assert.throws(()=>apply(s,'lead.apagar',{dealId:id}),/lixeira/i);
});
