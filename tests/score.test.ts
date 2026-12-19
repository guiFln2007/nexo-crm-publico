import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularScore,faixaDoScore,limparPrequal,pesosDe,pesosValidos,PESOS_PADRAO,PERGUNTAS} from '../lib/score';
import {mutateState} from '../lib/commands';
import {emptyState} from '../lib/crm';
import type {Actor} from '../lib/crm';

const dono = {userId:'dono',displayName:'Guilherme',email:'g@x.com'};
const actor: Actor = {isOwner:true,projects:['Meu projeto'],id:'dono',name:'Guilherme',
  role:'Administrador',allLeads:true,finance:true,export:true};

const MAXIMO = {caixa:'5K+',urgencia:'alta',conhecimento:'alto',experiencia:'roda',borba:'acompanha'};
const MINIMO = {caixa:'1K',urgencia:'baixa',conhecimento:'baixo',experiencia:'nunca',borba:'nao'};

test('tudo no máximo dá 100, e 100 é azul',()=>{
 const s = calcularScore(MAXIMO)!;
 assert.equal(s.valor,100);
 assert.equal(s.completo,true);
 assert.equal(faixaDoScore(s.valor).nome,'Quente');
});

test('1K com tudo no degrau mais baixo dá 16',()=>{
 // 6 (caixa) + 4 (urgência) + 3 (conhecimento) + 3 (experiência) + 0 (não
 // conhece o Borba). Cai na primeira faixa, a mais fria.
 const s = calcularScore(MINIMO)!;
 assert.equal(s.valor,16);
 assert.equal(s.completo,true);
 assert.equal(faixaDoScore(s.valor).nome,'Muito frio');
});

test('cada resposta vale o que foi combinado',()=>{
 const ponto=(campo:string,valor:string)=>calcularScore({[campo]:valor})!.valor;
 assert.deepEqual(['1K','2K','3K','4K','5K+'].map(v=>ponto('caixa',v)),[6,12,18,24,30]);
 assert.deepEqual(['baixa','media','alta'].map(v=>ponto('urgencia',v)),[4,12,20]);
 assert.deepEqual(['baixo','medio','alto'].map(v=>ponto('conhecimento',v)),[3,9,15]);
 assert.deepEqual(['nunca','tentou','roda'].map(v=>ponto('experiencia',v)),[3,9,15]);
 // "Não conhece" é zero de verdade: a pergunta conta como respondida.
 const naoConhece = calcularScore({borba:'nao'})!;
 assert.equal(naoConhece.valor,0);
 assert.equal(naoConhece.respondidas,1);
 assert.deepEqual(['viu','acompanha'].map(v=>ponto('borba',v)),[12,20]);
});

test('as faixas de cor cobrem 0 a 100 sem buraco nem sobreposição',()=>{
 const esperado:[number,string][]=[[0,'Muito frio'],[20,'Muito frio'],[21,'Frio'],[35,'Frio'],
  [36,'Morno'],[50,'Morno'],[51,'Atenção'],[65,'Atenção'],[66,'Bom'],[80,'Bom'],[81,'Quente'],[100,'Quente']];
 for(const [valor,nome] of esperado)assert.equal(faixaDoScore(valor).nome,nome,String(valor));
});

test('pergunta não respondida não pontua, e o lead fica incompleto',()=>{
 const s = calcularScore({caixa:'5K+',urgencia:'alta'})!;
 assert.equal(s.valor,50,'só o que foi respondido soma');
 assert.equal(s.respondidas,2);
 assert.equal(s.total,5);
 assert.equal(s.completo,false);
});

test('lead sem nenhuma resposta não tem score',()=>{
 // Diferente de score baixo: é o lead antigo, que ninguém pré-qualificou.
 assert.equal(calcularScore(undefined),null);
 assert.equal(calcularScore({}),null);
 assert.equal(calcularScore({notas:'só uma anotação'}),null);
});

test('resposta inventada é ignorada',()=>{
 assert.equal(calcularScore({caixa:'10K'}),null);
 assert.equal(limparPrequal({caixa:'10K',urgencia:'alta'})?.caixa,undefined);
 assert.equal(limparPrequal({caixa:'10K',urgencia:'alta'})?.urgencia,'alta');
 assert.equal(limparPrequal({notas:'   '}),undefined,'anotação em branco não cria pré-qualificação');
 assert.equal(limparPrequal('texto solto'),undefined);
});

test('peso que não soma 100 é recusado e cai no padrão',()=>{
 assert.equal(pesosValidos(PESOS_PADRAO),true);
 assert.equal(pesosValidos({...PESOS_PADRAO,caixa:40}),false,'somaria 110');
 assert.equal(pesosValidos({...PESOS_PADRAO,caixa:-10,urgencia:60}),false,'peso negativo');
 assert.deepEqual(pesosDe({...PESOS_PADRAO,caixa:40}),PESOS_PADRAO);
 // Peso trocado dentro da regra muda o score e mantém o teto em 100.
 const outros = {caixa:50,urgencia:20,conhecimento:10,experiencia:10,borba:10};
 assert.deepEqual(pesosDe(outros),outros);
 assert.equal(calcularScore(MAXIMO,outros)!.valor,100);
 assert.equal(calcularScore({caixa:'5K+'},outros)!.valor,50);
});

test('o máximo possível é sempre 100, qualquer que seja o peso válido',()=>{
 const soma = PERGUNTAS.reduce((v,q)=>v+PESOS_PADRAO[q.id],0);
 assert.equal(soma,100);
});

test('o lead guarda a pré-qualificação e o comando recusa resposta inválida',()=>{
 let s = emptyState(dono);
 s = mutateState(s,{type:'lead.save',payload:{name:'Fulano',phone:'11999999999',
   project:'Meu projeto',ownerId:'dono',source:'Instagram',value:0,
   prequal:{caixa:'5K+',urgencia:'alta',conhecimento:'alto',experiencia:'roda',borba:'acompanha',notas:'tem verba'}}},actor);
 const d = s.deals[0];
 assert.equal(d.prequal?.caixa,'5K+');
 assert.equal(d.prequal?.notas,'tem verba');
 assert.equal(calcularScore(d.prequal)!.valor,100);

 s = mutateState(s,{type:'lead.save',payload:{id:d.id,name:'Fulano',phone:'11999999999',
   project:'Meu projeto',ownerId:'dono',source:'Instagram',value:0,
   prequal:{caixa:'nao existe',urgencia:'media'}}},actor);
 assert.equal(s.deals[0].prequal?.caixa,undefined,'valor fora da lista não entra');
 assert.equal(s.deals[0].prequal?.urgencia,'media');
});

test('os pesos ficam no workspace e só o dono muda',()=>{
 let s = emptyState(dono);
 assert.equal(s.scorePesos,undefined,'nasce sem nada: vale o padrão');
 s = mutateState(s,{type:'score.pesos',payload:{pesos:{caixa:50,urgencia:20,conhecimento:10,experiencia:10,borba:10}}},actor);
 assert.deepEqual(s.scorePesos,{caixa:50,urgencia:20,conhecimento:10,experiencia:10,borba:10});
 assert.throws(()=>mutateState(s,{type:'score.pesos',payload:{pesos:{caixa:50,urgencia:20,conhecimento:10,experiencia:10,borba:40}}},actor),/100/);
 const sdr:Actor={...actor,isOwner:false,role:'SDR',allLeads:false,finance:false,export:false};
 assert.throws(()=>mutateState(s,{type:'score.pesos',payload:{pesos:PESOS_PADRAO}},sdr));
});
