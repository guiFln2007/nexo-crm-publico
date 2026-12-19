import test from 'node:test';
import assert from 'node:assert/strict';
import {cardQueRecebeVenda, PROJETO_MENTORIA} from '../lib/integracoes/pipeline';
import {emptyState} from '../lib/crm';
import type {Deal, Sale, State} from '../lib/crm';

// O pipeline é 100% manual desde 20/11/2026.
//
// Antes, a venda que caía da TMB criava um card em WIN ou movia para WIN o
// card que a equipe já trabalhava — foi o que aconteceu com o Diego Fucs, que
// pulou sozinho para Call feita no instante em que a venda chegou. Foram 116
// cards em WIN sem SDR e sem closer que ninguém pediu.
//
// Esta é a regra que, ao falhar, inventa fechamento que ninguém fez.

const base = (): State => ({...emptyState({userId: 'dono', displayName: 'Gui', email: 'g@x.com'}), projects: [PROJETO_MENTORIA]});

function comCard(stage: Deal['stage'], extra: Partial<Deal> = {}, vendas: Sale[] = []): State {
 const s = base();
 s.contacts.push({id: 'c1', project: PROJETO_MENTORIA, name: 'Diego Fucs', company: '', email: 'diego@example.com', phone: '', instagram: ''});
 s.deals.push({...({} as Deal), id: 'd1', contactId: 'c1', project: PROJETO_MENTORIA, stage, value: 0, ...extra});
 s.sales = vendas;
 return s;
}

test('venda só entra em card que uma pessoa marcou como WIN', () => {
 assert.equal(cardQueRecebeVenda(comCard('won'), 'c1')?.id, 'd1');
});

test('card em qualquer outra etapa não recebe venda — é o caso do Diego Fucs', () => {
 // O card dele estava em Call feita e a venda da TMB o empurrou para WIN.
 for (const stage of ['conversation', 'booking', 'scheduled', 'callDone', 'followup', 'lost'] as const) {
  assert.equal(cardQueRecebeVenda(comCard(stage), 'c1'), undefined, stage);
 }
});

test('card que já tem venda ativa não recebe outra', () => {
 // Senão a mesma pessoa entraria duas vezes no faturamento.
 const s = comCard('won', {}, [{...({} as Sale), id: 's1', dealId: 'd1', status: 'Ativa'}]);
 assert.equal(cardQueRecebeVenda(s, 'c1'), undefined);
 // Venda cancelada não segura o lugar: o card volta a poder receber.
 const cancelada = comCard('won', {}, [{...({} as Sale), id: 's1', dealId: 'd1', status: 'Cancelada'}]);
 assert.equal(cardQueRecebeVenda(cancelada, 'c1')?.id, 'd1');
});

test('card na lixeira não recebe venda', () => {
 assert.equal(cardQueRecebeVenda(comCard('won', {deletedAt: '2026-11-20T00:00:00.000Z'}), 'c1'), undefined);
});

test('contato sem card nenhum não faz a venda inventar um', () => {
 // A venda fica aguardando: entra em Vendas e em Compradores, e espera o
 // closer fechar na mão para ser vinculada.
 assert.equal(cardQueRecebeVenda(base(), 'c-inexistente'), undefined);
});

test('card de outra operação não recebe a venda da mentoria', () => {
 const s = comCard('won', {project: 'Outra operação'});
 assert.equal(cardQueRecebeVenda(s, 'c1'), undefined);
});

// 14/12/2026: o reset deixou só Ganho no quadro. Venda nova de lead arquivado
// tem de trazer o card de volta, senão a venda some do pipeline.
import {desarquivarPorVenda} from '../lib/integracoes/pipeline';

function arquivado(): State {
 const s = comCard('conversation');
 s.reset = {em: '2026-12-14T03:00:00.000Z', cards: ['d1', 'outro'], calls: [], tasks: [], followups: []};
 s.deals[0].history = [];
 return s;
}

test('venda paga depois do reset desarquiva o card do comprador, sem mudar a etapa', () => {
 const s = arquivado();
 assert.deepEqual(desarquivarPorVenda(s, 'c1', '2026-12-14T18:30:00.000Z', 'P1', 'tmb'), ['d1']);
 assert.deepEqual(s.reset!.cards, ['outro']);
 assert.equal(s.deals[0].stage, 'conversation');
 assert.match(s.deals[0].history[0].text, /desarquivado.*TMB.*P1/);
});

test('venda de antes do reset não desarquiva nada (a varredura relê tudo a cada rodada)', () => {
 const s = arquivado();
 assert.deepEqual(desarquivarPorVenda(s, 'c1', '2026-12-10T12:00:00.000Z', 'P0', 'tmb'), []);
 assert.deepEqual(s.reset!.cards, ['d1', 'outro']);
});

test('sem reset ou contato sem card arquivado: não mexe', () => {
 const s = comCard('won');
 assert.deepEqual(desarquivarPorVenda(s, 'c1', '2026-12-14T18:30:00.000Z', 'P1', 'tmb'), []);
 const a = arquivado();
 assert.deepEqual(desarquivarPorVenda(a, 'outro-contato', '2026-12-14T18:30:00.000Z', 'P1', 'tmb'), []);
});
