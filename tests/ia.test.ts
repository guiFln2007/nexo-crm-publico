// A IA só pode ler, e nada de cliente pode sair daqui. É isso que está testado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FERRAMENTAS,INSTRUCAO,executar,semDadoPessoal,type Contexto} from '../lib/ia/ferramentas';
import {telaDaRota} from '../lib/telas';
import type {State} from '../lib/crm';

const estado=(x:Partial<State>={}):State=>({
 rodizioLeads:{ativo:false,minutos:15},devolucoes:[],schemaVersion:2,ownerId:'dono',projects:['Mentoria'],
 projectDetails:{},funnels:[],experiments:[],feedback:[],
 contacts:[{id:'c1',name:'Fulano de Tal',company:'',email:'fulano@cliente.com',phone:'11999990000',instagram:'@fulano'}],
 members:[{id:'dono',name:'Guilherme',email:'g@x.com',role:'Administrador',active:true,allLeads:true,finance:true,export:true,projects:['Mentoria']}],
 deals:[],tasks:[],meetings:[],sales:[],fees:[],messages:[],rules:[],logs:[],audit:[],lossReasons:[],
 teams:[],followups:[],followupNotices:[],followupDaily:{},operationMaps:{},
 learning:{tracks:[],lessons:[],progress:[],scripts:[],calls:[],onboarding:[],onboarded:[]},
 success:{alunos:[],etapas:[],provas:[]} as unknown as State['success'],
 settings:{name:'Nexo',timezone:'America/Sao_Paulo',workingStart:'09:00',workingEnd:'18:00',slaHours:4},
 integrations:{},...x,
} as State);

const ctx=(x:Partial<Contexto>={}):Contexto=>({state:estado(),vendasDeLeads:[],vendasPorLinha:[],produtos:[],...x});

test('a peneira tira dado de cliente em qualquer profundidade',()=>{
 const sujo={total:3,comprador:{nome:'Fulano'},lista:[{email:'a@b.com',phone:'119',valor:10}],texto:'oi tudo bem'};
 const limpo=semDadoPessoal(sujo) as Record<string,unknown>;
 const serializado=JSON.stringify(limpo);
 for (const proibido of ['Fulano','a@b.com','119','oi tudo bem']) {
  assert.ok(!serializado.includes(proibido),`vazou: ${proibido}`);
 }
 assert.equal((limpo.lista as {valor:number}[])[0].valor,10,'o número tem de sobreviver');
 assert.equal(limpo.total,3);
});

test('nenhuma ferramenta escreve: o estado sai igual ao que entrou',()=>{
 const c=ctx();
 const antes=JSON.stringify(c.state);
 for (const f of FERRAMENTAS) executar(f.nome,{de:'2026-11-01',ate:'2026-11-18',dias:30},c);
 assert.equal(JSON.stringify(c.state),antes,'ferramenta de leitura não pode mexer no documento');
});

test('ferramenta desconhecida não explode, devolve erro',()=>{
 const r=executar('apagar_tudo',{},ctx()) as {erro?:string};
 assert.match(r.erro ?? '',/desconhecida/);
});

test('sem percentual configurado, a IA é mandada dizer que falta configurar',()=>{
 const r=executar('metricas_periodo',{de:'2026-11-01',ate:'2026-11-18'},ctx()) as {comissoes:{configurada:boolean;aviso?:string}};
 assert.equal(r.comissoes.configurada,false);
 assert.match(r.comissoes.aviso ?? '',/falta configurar|Não calcule/i);
});

test('a instrução proíbe o modelo de fazer conta por fora',()=>{
 assert.match(INSTRUCAO,/não calcule/i);
 assert.match(INSTRUCAO,/não tem o dado/i);
});

test('a rota da IA cai no gate de administração',()=>{
 assert.equal(telaDaRota('/api/ia'),'admin');
});
