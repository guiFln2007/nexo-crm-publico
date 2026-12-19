import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TELAS,podeVerTela,telaDaRota,telaInicial,podeExportar,type Tela} from '../lib/telas';
import {accessible,podeEditarLead} from '../lib/crm';
import type {Actor,Deal,Role} from '../lib/crm';

const ator=(role:Role,extra:Partial<Actor>={}):Actor=>({
 isOwner:false,projects:['Mentoria'],id:'x',name:'Fulano',role,allLeads:false,finance:false,export:false,...extra,
});

const dono=ator('Administrador',{isOwner:true});
const sdr=ator('SDR');
const closer=ator('Closer');
const cs=ator('Suporte/CS');
const editor=ator('Editor');

test('o dono entra em todas as telas que existem',()=>{
 for(const tela of Object.keys(TELAS) as Tela[]){
  if(TELAS[tela].desligada)continue;
  assert.equal(podeVerTela(tela,dono),true,tela);
 }
});

test('tela desligada fecha para todo mundo, o dono inclusive',()=>{
 // Conversas saiu do produto. O dono é quem prova a regra: "Ver como" só tira
 // acesso, então se fecha para ele, fecha para qualquer papel simulado.
 assert.equal(TELAS.inbox.desligada,true);
 for(const a of [dono,sdr,closer,cs,editor,ator('Gestor')])assert.equal(podeVerTela('inbox',a),false,a.role);
 assert.notEqual(telaInicial(sdr),'inbox');
 assert.notEqual(telaInicial(cs),'inbox');
 // A rota de envio de DM é dela: fechar a tela fecha a porta do servidor junto.
 assert.equal(telaDaRota('/api/instagram/enviar'),'inbox');
 assert.equal(podeVerTela(telaDaRota('/api/instagram/enviar')!,dono),false);
});

test('SDR e closer veem o trabalho do dia e nada de dinheiro',()=>{
 for(const a of [sdr,closer]){
  for(const tela of ['pipeline','leads','agenda','tasks','followupInfinite','training'] as Tela[])assert.equal(podeVerTela(tela,a),true,tela);
  for(const tela of ['finance','team','admin','integrations','compradores','operations','funnels'] as Tela[])assert.equal(podeVerTela(tela,a),false,tela);
 }
});

test('Suporte/CS cuida de quem já comprou, e não do pipeline',()=>{
 for(const tela of ['success','compradores','training'] as Tela[])assert.equal(podeVerTela(tela,cs),true,tela);
 for(const tela of ['pipeline','leads','finance','team','admin'] as Tela[])assert.equal(podeVerTela(tela,cs),false,tela);
});

test('Editor mexe em conteúdo e não vê lead',()=>{
 assert.equal(podeVerTela('courses',editor),true);
 for(const tela of ['pipeline','leads','finance'] as Tela[])assert.equal(podeVerTela(tela,editor),false,tela);
});

test('financeiro, equipe, administração e integrações são só do admin',()=>{
 // Nem a flag de finance abre a tela: ela governa o dado dentro das outras.
 const comFinance=ator('Closer',{finance:true});
 for(const tela of ['finance','team','admin','integrations'] as Tela[]){
  assert.equal(podeVerTela(tela,comFinance),false,tela);
  assert.equal(podeVerTela(tela,ator('Administrador')),true,tela);
 }
});

test('tela desconhecida é negada, não liberada',()=>{
 assert.equal(podeVerTela('inventada' as Tela,sdr),false);
});

test('a primeira tela é sempre uma que a pessoa pode abrir',()=>{
 for(const a of [dono,sdr,closer,cs,editor])assert.equal(podeVerTela(telaInicial(a),a),true,a.role);
});

test('o endpoint cai na mesma regra da tela',()=>{
 assert.equal(telaDaRota('/api/equipe'),'team');
 assert.equal(telaDaRota('/api/compradores'),'compradores');
 assert.equal(telaDaRota('/api/produtos'),'admin');
 assert.equal(telaDaRota('/api/fontes'),'integrations');
 assert.equal(telaDaRota('/api/integrations/instagram/status'),'integrations');
 assert.equal(telaDaRota('/api/crm'),null);
 // Prefixo não pode pegar rota parecida de outro assunto.
 assert.equal(telaDaRota('/api/equipezinha'),null);
});

test('exportar é do admin, e a flag do perfil não abre essa porta',()=>{
 assert.equal(podeExportar(sdr),false);
 assert.equal(podeExportar(dono),true);
 // A flag existia e era concedível a qualquer papel: não vale mais nada aqui,
 // e quem recusa de verdade é /api/exportar.
 assert.equal(podeExportar(ator('SDR',{export:true})),false);
});

// O que mais dói não é a tela de hoje: é a tela nova que alguém adiciona no
// menu e esquece de cadastrar aqui. Sem regra, podeVerTela nega — mas é melhor
// o teste gritar do que a pessoa descobrir que o menu sumiu para o time todo.
test('toda tela do menu tem regra cadastrada',()=>{
 // O teste roda do bundle em .sites-runtime, então o caminho sai da raiz do
 // projeto, não de import.meta.url.
 const fonte=readFileSync(`${process.cwd()}/components/crm.tsx`,'utf8');
 const bloco=fonte.slice(fonte.indexOf('const nav='),fonte.indexOf('] as const;',fonte.indexOf('const nav=')));
 const telasDoMenu=[...bloco.matchAll(/page:'([A-Za-z]+)'/g)].map(m=>m[1]);
 assert.ok(telasDoMenu.length>15,'não consegui ler o menu em crm.tsx');
 for(const tela of telasDoMenu)assert.ok(tela in TELAS,`a tela "${tela}" está no menu e não tem regra em lib/telas.ts`);
});

// --- ver e editar no pipeline ---------------------------------------------

const lead = (dono: string, extra: Partial<Deal> = {}): Deal => ({
 ...({} as Deal), id: 'd1', project: 'Mentoria', ownerId: dono, stage: 'conversation', ...extra,
});

test('cada um só vê o que é seu: o lead do colega some do quadro',()=>{
 // A regra virou em 20/11/2026. Antes o quadro era da operação inteira.
 const doColega=lead('outra-pessoa');
 for(const a of [sdr,closer])assert.equal(accessible(doColega,a),false,a.role);
 assert.equal(accessible(doColega,dono),true,'o dono continua vendo tudo');
 // E a operação continua separando antes disso: quem não tem a operação não vê.
 assert.equal(accessible(lead('x',{sdrId:'x'}),ator('SDR',{projects:['Outra']})),false);
});

test('um SDR não vê o lead do outro SDR',()=>{
 const sdr1=ator('SDR',{id:'sdr-1'});
 const sdr2=ator('SDR',{id:'sdr-2'});
 const doSdr1=lead('sdr-1',{sdrId:'sdr-1'});
 assert.equal(accessible(doSdr1,sdr1),true);
 assert.equal(accessible(doSdr1,sdr2),false,'lead do colega não aparece nem pela API');
 assert.equal(podeEditarLead(doSdr1,sdr2),false);
 assert.equal(podeEditarLead(doSdr1,sdr1),true);
});

test('o closer vê a call que é dele, e só a partir de Call agendada',()=>{
 const closerA=ator('Closer',{id:'closer-a'});
 const closerB=ator('Closer',{id:'closer-b'});
 // Lead ainda em conversa é trabalho do SDR, mesmo com closer já definido.
 assert.equal(accessible(lead('sdr-1',{sdrId:'sdr-1',closerId:'closer-a'}),closerA),false);
 for(const stage of ['scheduled','callDone','won','lost','followup'] as const){
  const call=lead('sdr-1',{sdrId:'sdr-1',closerId:'closer-a',stage});
  assert.equal(accessible(call,closerA),true,stage);
  assert.equal(accessible(call,closerB),false,`closer B não vê a call do closer A em ${stage}`);
  assert.equal(accessible(call,dono),true,`o dono vê em ${stage}`);
 }
});

test('lead antigo sem SDR e sem closer fica só com o dono',()=>{
 // Eram 116 dos 118 leads quando a regra entrou.
 const orfao=lead('',{sdrId:'',closerId:''});
 for(const a of [sdr,closer,ator('Administrador'),ator('Gestor')])assert.equal(accessible(orfao,a),false,a.role);
 assert.equal(accessible(orfao,dono),true);
});

test('cargo de Administrador não abre o lead dos outros; quem manda é estar no lead',()=>{
 // Caio e Kaio são Administrador no cadastro e enxergam como Closer e SDR.
 const doColega=lead('outra-pessoa',{sdrId:'outra-pessoa'});
 assert.equal(accessible(doColega,ator('Administrador')),false);
 assert.equal(accessible(doColega,ator('Gestor')),false);
 assert.equal(accessible(doColega,ator('SDR',{allLeads:true})),false,'allLeads saiu da regra');
 assert.equal(podeEditarLead(doColega,ator('Administrador')),false);
});

test('editar é de quem responde pelo lead',()=>{
 const meu=lead('x');
 const comoSdr=lead('outra-pessoa',{sdrId:'x'} as Partial<Deal>);
 const comoCloser=lead('outra-pessoa',{closerId:'x',stage:'scheduled'} as Partial<Deal>);
 assert.equal(podeEditarLead(meu,sdr),true);
 assert.equal(podeEditarLead(comoSdr,sdr),true);
 assert.equal(podeEditarLead(comoCloser,closer),true);
 assert.equal(podeEditarLead(lead('outra-pessoa'),dono),true,'o dono mexe em tudo');
});

test('o Editor não entra no pipeline nem para olhar',()=>{
 // 'x' é o id dos atores de teste: o lead tem que ser de outra pessoa.
 assert.equal(accessible(lead('outra-pessoa'),editor),false);
 assert.equal(podeEditarLead(lead('outra-pessoa'),editor),false);
});
