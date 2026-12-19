// Aquisição > Formulários: o painel que a tela mostra, montado das respostas
// gravadas e do documento do CRM.
//
// O que se prova: os números do topo (pessoas únicas, respostas, quentes pelo
// corte do score), a etapa ATUAL do lead, o reenvio contando como resposta e
// não como pessoa, o lead apagado sumindo, o recorte por operação e a entrada
// refeita a partir da ficha para o lead que chegou antes da tabela existir.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {montarPainel, CORTE_QUENTE, type RespostaGravada} from '../lib/formularios';
import {aplicarFormulario} from '../lib/formulario';
import {camposDaAplicacao, lerAplicacao, ETIQUETA_DA_APLICACAO, NOME_DO_FORMULARIO, ORIGEM_DA_APLICACAO} from '../lib/aplicacao';
import {emptyState, type Actor, type State} from '../lib/crm';
import {podeVerTela, telaDaRota} from '../lib/telas';

const OP = 'Mentoria AdsBorba', OUTRA = 'Outra operação';

function workspace(): State {
  const s = emptyState({userId: 'dono', displayName: 'Dona', email: 'dona@exemplo.com'});
  s.projects = [OP, OUTRA];
  return s;
}
const dono = {id: 'dono', isOwner: true, role: 'Administrador', projects: [OP, OUTRA]} as unknown as Actor;
const gestorDaOutra = {id: 'g', isOwner: false, role: 'Gestor', projects: [OUTRA]} as unknown as Actor;

let n = 0;
function entra(s: State, nome: string, telefone: string, score: number | null, op = OP, formulario = NOME_DO_FORMULARIO, em = `2026-12-19T1${n}:00:00.000Z`) {
  n += 1;
  const g = aplicarFormulario(s, {nome, telefone, email: `${nome.split(' ')[0].toLowerCase()}@exemplo.com`, operacao: op, formulario, origem: 'Site'}, {funil: op === OP ? ORIGEM_DA_APLICACAO : undefined});
  const linha: RespostaGravada = {
    id: `r${n}`, formulario, operacao: op, dealId: g.dealId, nome, email: null, telefone, instagram: null,
    score, respostas: score === null ? [] : [['Objetivo em 6 meses', 'Fazendo minhas primeiras vendas no digital']],
    utm: score === null ? {} : {utm_source: 'ig', utm_campaign: 'story'}, origem: score === null ? null : 'ig', em,
  };
  return {state: g.state, linha};
}

test('o formulário do 0 aos 100k aparece ativo, com link, mesmo sem nenhuma resposta', () => {
  const p = montarPainel([], workspace(), dono);
  assert.equal(p.formularios.length, 1);
  const f = p.formularios[0];
  assert.equal(f.nome, NOME_DO_FORMULARIO);
  assert.equal(f.operacao, OP);
  assert.equal(f.link, '/aplicacao');
  assert.equal(f.ativo, true);
  assert.match(f.criadoEm, /^2026-12-19/);
  assert.deepEqual(p.totais, {pessoas: 0, respostas: 0, quentes: 0, formularios: 1});
  assert.equal(p.corteQuente, CORTE_QUENTE);
  assert.match(p.criterioQuente, /70/);
});

test('números do topo: pessoas únicas, respostas, quentes pelo score mais recente', () => {
  let s = workspace();
  const a = entra(s, 'Ana Souza', '11911110001', 82); s = a.state;
  const b = entra(s, 'Bruno Lima', '11911110002', 40); s = b.state;
  const b2 = entra(s, 'Bruno Lima', '11911110002', 75); s = b2.state; // reenvio, agora quente
  const c = entra(s, 'Carla Dias', '11911110003', 69); s = c.state; // um abaixo do corte
  assert.equal(b.linha.dealId, b2.linha.dealId, 'reenvio cai no mesmo lead');
  const p = montarPainel([a.linha, b.linha, b2.linha, c.linha], s, dono);
  assert.deepEqual(p.totais, {pessoas: 3, respostas: 4, quentes: 2, formularios: 1});
  const f = p.formularios[0];
  assert.deepEqual([f.respostas, f.pessoas, f.quentes], [4, 3, 2]);
  // mais recente primeiro; o SEGUNDO envio do Bruno é o reenvio
  assert.deepEqual(p.entradas.map((e) => e.nome), ['Carla Dias', 'Bruno Lima', 'Bruno Lima', 'Ana Souza']);
  assert.deepEqual(p.entradas.map((e) => e.reenvio), [false, true, false, false]);
  assert.deepEqual(p.entradas.map((e) => e.quente), [false, true, false, true]);
});

test('a etapa é a ATUAL do lead, e lead na lixeira ou apagado some', () => {
  let s = workspace();
  const a = entra(s, 'Ana Souza', '11911110001', 82); s = a.state;
  const b = entra(s, 'Bruno Lima', '11911110002', 50); s = b.state;
  assert.equal(montarPainel([a.linha, b.linha], s, dono).entradas.find((e) => e.nome === 'Ana Souza')!.etapaNome, 'Em conversa');
  s.deals.find((d) => d.id === a.linha.dealId)!.stage = 'booking';
  assert.equal(montarPainel([a.linha, b.linha], s, dono).entradas.find((e) => e.nome === 'Ana Souza')!.etapaNome, 'Marcando call');
  s.deals.find((d) => d.id === b.linha.dealId)!.deletedAt = '2026-12-19T20:00:00.000Z';
  const sem = montarPainel([a.linha, b.linha], s, dono);
  assert.deepEqual(sem.entradas.map((e) => e.nome), ['Ana Souza']);
  s.deals = s.deals.filter((d) => d.id !== a.linha.dealId);
  assert.deepEqual(montarPainel([a.linha, b.linha], s, dono).totais, {pessoas: 0, respostas: 0, quentes: 0, formularios: 1});
});

test('cada pessoa só vê as operações dela', () => {
  let s = workspace();
  const a = entra(s, 'Ana Souza', '11911110001', 82); s = a.state;
  const x = entra(s, 'Xis Externo', '11911110009', null, OUTRA, 'Isca do PDF'); s = x.state;
  const pDono = montarPainel([a.linha, x.linha], s, dono);
  assert.deepEqual(pDono.formularios.map((f) => f.nome), [NOME_DO_FORMULARIO, 'Isca do PDF']);
  const pGestor = montarPainel([a.linha, x.linha], s, gestorDaOutra);
  assert.deepEqual(pGestor.formularios.map((f) => f.nome), ['Isca do PDF']);
  assert.deepEqual(pGestor.entradas.map((e) => e.nome), ['Xis Externo']);
  assert.equal(pGestor.formularios[0].temScore, false);
  assert.equal(pGestor.totais.quentes, 0);
  // filtro da operação escolhida no menu
  assert.deepEqual(montarPainel([a.linha, x.linha], s, dono, OP).entradas.map((e) => e.nome), ['Ana Souza']);
});

test('lead do formulário que entrou antes da tabela é refeito a partir da ficha', () => {
  const lido = lerAplicacao({
    respostas: {objetivo: 2, momento: 3, faturamento: 1, trafego: 0, trava: [0, 2], tempo: 2, porque_agora: 'Quero sair do zero agora, estou decidido.', investimento: 3, inicio: 0},
    contato: {nome: 'Maria da Silva', whatsapp: '(11) 98877-6655', email: 'maria@exemplo.com', instagram: 'maria.silva'},
    utm: {utm_source: 'ig', utm_campaign: 'story'},
  });
  assert.ok(lido.ok);
  const a = lido.dados;
  const g = aplicarFormulario(workspace(), a.entrada, {funil: ORIGEM_DA_APLICACAO, etiqueta: ETIQUETA_DA_APLICACAO, campos: camposDaAplicacao(a)});
  const p = montarPainel([], g.state, dono);
  assert.equal(p.entradas.length, 1);
  const e = p.entradas[0];
  assert.equal(e.nome, 'Maria da Silva');
  assert.equal(e.score, a.score);
  assert.equal(e.respostas.length, 9, 'as 9 perguntas (o contato vem nos campos próprios)');
  assert.deepEqual(e.utm, {utm_source: 'ig', utm_campaign: 'story'});
  assert.equal(p.formularios[0].respostas, 1);
});

test('a rota é da tela Formulários: SDR e closer não passam', () => {
  assert.equal(telaDaRota('/api/formularios'), 'forms');
  const comPapel = (role: string) => ({isOwner: false, role, projects: [OP]} as unknown as Actor);
  assert.equal(podeVerTela('forms', comPapel('Gestor')), true);
  assert.equal(podeVerTela('forms', comPapel('Administrador')), true);
  assert.equal(podeVerTela('forms', comPapel('SDR')), false);
  assert.equal(podeVerTela('forms', comPapel('Closer')), false);
});

test('a tela não usa mais localStorage nem fala em MVP', () => {
  const tela = readFileSync('components/growth/formularios.tsx', 'utf8');
  assert.doesNotMatch(tela, /localStorage|growth-mvp|MVP/);
  assert.match(tela, /\/api\/formularios/);
});
