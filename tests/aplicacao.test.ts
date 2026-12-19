// Formulário de aplicação do Projeto 0 aos 100k.
//
// O que se prova: a conta do score é a da página antiga, o servidor recusa o
// que a página nunca mandaria, o lead nasce onde deve (Em conversa, origem
// Projeto 0 aos 100k, respostas na ficha) e o envio repetido NÃO apaga o que o
// SDR já escreveu no card.
import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularScoreAplicacao, camposDaAplicacao, lerAplicacao, CAMPO_SCORE, ORIGEM_DA_APLICACAO} from '../lib/aplicacao';
import {aplicarFormulario, avisoDaAplicacao, quemAvisarAplicacao} from '../lib/formulario';
import {emptyState, type State} from '../lib/crm';

const OP = 'Mentoria AdsBorba';

function workspace(): State {
  const s = emptyState({userId: 'dono', displayName: 'Dona', email: 'dona@exemplo.com'});
  s.projects = [OP];
  s.members = [
    {id: 'dono', name: 'Dona', email: 'dona@exemplo.com', role: 'Administrador', active: true, projects: [OP]},
    {id: 'sdr1', name: 'João', email: 'joao@exemplo.com', role: 'SDR', active: true, projects: [OP]},
    {id: 'sdr2', name: 'Saiu', email: 'saiu@exemplo.com', role: 'SDR', active: false, projects: [OP]},
    {id: 'adm', name: 'Kaio', email: 'kaio@exemplo.com', role: 'Administrador', funcao: 'SDR', active: true, projects: [OP]},
    {id: 'cl1', name: 'Matheus', email: 'matheus@exemplo.com', role: 'Closer', active: true, projects: [OP]},
  ] as unknown as State['members'];
  return s;
}

const envio = (extra: Record<string, unknown> = {}) => ({
  respostas: {objetivo: 2, momento: 3, faturamento: 1, trafego: 0, trava: [0, 2], tempo: 2, porque_agora: 'Quero sair do zero agora, estou decidido.', investimento: 3, inicio: 0},
  contato: {nome: 'Maria da Silva', whatsapp: '(11) 98877-6655', email: 'Maria@Exemplo.com', instagram: 'https://instagram.com/maria.silva/'},
  utm: {utm_source: 'ig', utm_campaign: 'story', lixo: 'x'},
  ...extra,
});

test('score: mesmos pesos da página antiga', () => {
  assert.equal(calcularScoreAplicacao({objetivo: 3, momento: 3, faturamento: 3, trafego: 3, trava: [3], tempo: 3, investimento: 4, inicio: 0}), 100);
  // mínimo: tudo na opção de menor ponto
  // (1 + 1 + 2 + 2 + 2 + 0 + 0 + 0) / 56 = 8/56
  assert.equal(calcularScoreAplicacao({objetivo: 0, momento: 0, faturamento: 0, trafego: 0, trava: [0], tempo: 0, investimento: 0, inicio: 3}), Math.round(8 / 56 * 100));
  // múltipla escolha vale o MAIOR ponto marcado
  const so1 = calcularScoreAplicacao({objetivo: 0, momento: 0, faturamento: 0, trafego: 0, trava: [0], tempo: 0, investimento: 0, inicio: 3});
  const com4 = calcularScoreAplicacao({objetivo: 0, momento: 0, faturamento: 0, trafego: 0, trava: [0, 2], tempo: 0, investimento: 0, inicio: 3});
  assert.equal(com4 - so1, Math.round(14 / 56 * 100) - Math.round(8 / 56 * 100));
});

test('lê o envio: normaliza contato, UTM e calcula o score no servidor', () => {
  const r = lerAplicacao(envio({score: 100}));
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.dados.entrada.telefone, '11988776655');
  assert.equal(r.dados.entrada.email, 'maria@exemplo.com');
  assert.equal(r.dados.entrada.instagram, 'maria.silva');
  assert.deepEqual(r.dados.utm, {utm_source: 'ig', utm_campaign: 'story'});
  // 3+4+4+2+8+3+12+6 = 42 de 56; o `score` mandado pelo navegador é ignorado
  assert.equal(r.dados.score, 75);
  const campos = camposDaAplicacao(r.dados);
  assert.equal(campos[CAMPO_SCORE], '75/100');
  assert.equal(campos['O que trava'], 'Não sei por onde começar e fico perdido com tanta informação | Já anunciei, mas não vende, ou vende um dia e depois morre');
  assert.equal(campos['UTM'], 'utm_source=ig · utm_campaign=story');
});

test('recusa o que a página nunca mandaria', () => {
  assert.equal(lerAplicacao({}).ok, false);
  assert.equal(lerAplicacao(envio({respostas: {...envio().respostas, faturamento: 9}})).ok, false, 'opção fora da lista');
  assert.equal(lerAplicacao(envio({respostas: {...envio().respostas, trava: [0, 1, 2, 3]}})).ok, false, 'mais de 3 na múltipla');
  assert.equal(lerAplicacao(envio({respostas: {...envio().respostas, trava: []}})).ok, false, 'múltipla vazia');
  assert.equal(lerAplicacao(envio({respostas: {...envio().respostas, porque_agora: 'curto'}})).ok, false, 'texto curto');
  assert.equal(lerAplicacao(envio({contato: {...envio().contato, nome: 'Maria'}})).ok, false, 'sem sobrenome');
  assert.equal(lerAplicacao(envio({contato: {...envio().contato, whatsapp: '9999'}})).ok, false, 'telefone curto');
  assert.equal(lerAplicacao(envio({contato: {...envio().contato, email: 'x@'}})).ok, false, 'e-mail inválido');
});

test('lead novo: Em conversa, origem do 0 aos 100k, respostas na ficha', () => {
  const r = lerAplicacao(envio());
  assert.ok(r.ok);
  if (!r.ok) return;
  const g = aplicarFormulario(workspace(), r.dados.entrada, {funil: ORIGEM_DA_APLICACAO, etiqueta: 'Aplicação 0 aos 100k', campos: camposDaAplicacao(r.dados), historico: 'score 75/100'});
  assert.equal(g.jaEra, false);
  const d = g.state.deals.find((x) => x.id === g.dealId)!;
  assert.equal(d.stage, 'conversation');
  assert.equal(d.project, OP);
  assert.equal(g.state.funnels.find((f) => f.id === d.funnelId)?.name, ORIGEM_DA_APLICACAO);
  assert.equal(d.fields[CAMPO_SCORE], '75/100');
  assert.ok(d.tags.includes('Aplicação 0 aos 100k'));
  assert.ok(d.history.some((h) => /score 75\/100/.test(h.text)));
});

test('envio repetido atualiza a ficha e não apaga o trabalho do SDR', () => {
  const r = lerAplicacao(envio());
  assert.ok(r.ok);
  if (!r.ok) return;
  const extras = {funil: ORIGEM_DA_APLICACAO, campos: camposDaAplicacao(r.dados)};
  const g1 = aplicarFormulario(workspace(), r.dados.entrada, extras);
  const d1 = g1.state.deals.find((x) => x.id === g1.dealId)!;
  Object.assign(d1, {notes: 'Conversa boa, quer o plano anual', closerId: 'cl1', sdrId: 'sdr1', value: 450000, stage: 'booking', product: 'Mentoria'});
  // mesmo e-mail, telefone diferente, score diferente
  const r2 = lerAplicacao(envio({contato: {...envio().contato, whatsapp: '21912345678'}, respostas: {...envio().respostas, investimento: 0}}));
  assert.ok(r2.ok);
  if (!r2.ok) return;
  const g2 = aplicarFormulario(g1.state, r2.dados.entrada, {funil: ORIGEM_DA_APLICACAO, campos: camposDaAplicacao(r2.dados)});
  assert.equal(g2.jaEra, true);
  assert.equal(g2.dealId, g1.dealId);
  assert.equal(g2.dono, 'sdr1');
  assert.equal(g2.state.deals.length, 1, 'não duplica');
  const d2 = g2.state.deals[0];
  assert.equal(d2.notes, 'Conversa boa, quer o plano anual');
  assert.equal(d2.closerId, 'cl1');
  assert.equal(d2.value, 450000);
  assert.equal(d2.stage, 'booking');
  assert.equal(d2.product, 'Mentoria');
  assert.equal(d2.fields[CAMPO_SCORE], `${r2.dados.score}/100`);
  assert.match(d2.history[0].text, /Já estava no CRM/);
});

test('aviso vai para o dono, os Administradores e os SDRs ativos, uma vez por pessoa', () => {
  const s = workspace();
  assert.deepEqual(quemAvisarAplicacao(s).map((m) => m.id).sort(), ['adm', 'dono', 'sdr1']);
  const a = avisoDaAplicacao('Maria da Silva', 75, false, 'abc');
  assert.equal(a.titulo, 'Novo lead | Projeto 0 aos 100k');
  assert.equal(a.texto, 'Maria da Silva · score 75/100');
  assert.equal(a.url, '/?lead=abc');
});
