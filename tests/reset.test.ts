// O reset das métricas: zerar o contador não desarquiva nada.
//
// `state.reset` guarda duas coisas — a DATA DE INÍCIO da operação e a LISTA do
// que sai da tela. A lista era SUBSTITUÍDA a cada reset, e isso tinha um efeito
// que ninguém pediu: em 02/12 o reset novo arquivou os 3 cards do pipeline e
// DEVOLVEU 2 cards de teste de 19/11 que o reset anterior já havia tirado.
//
// Quem mexer aqui tem de manter as duas promessas: um reset novo acrescenta, e
// `reset.desfazer` devolve tudo de uma vez.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mutateState} from '../lib/commands';
import {emptyState, type Actor, type State} from '../lib/crm';
import {semArquivados} from '../lib/reset';

const dono: Actor = {
  id: 'dono', name: 'Dona do CRM', email: 'dona@exemplo.com', role: 'Administrador',
  isOwner: true, finance: true, allLeads: true, export: true, projects: ['Mentoria AdsBorba'],
} as unknown as Actor;

/** Um estado com dois cards, cada um com uma call pendurada. */
function comDoisCards(): State {
  const s = emptyState({userId: 'dono', displayName: 'Dona do CRM', email: 'dona@exemplo.com'});
  s.projects = ['Mentoria AdsBorba'];
  s.contacts = [
    {id: 'c1', project: 'Mentoria AdsBorba', name: 'Lead de novembro', company: '', email: '', phone: '', instagram: ''},
    {id: 'c2', project: 'Mentoria AdsBorba', name: 'Lead de dezembro', company: '', email: '', phone: '', instagram: ''},
  ];
  const card = (id: string, contactId: string, at: string) => ({
    id, contactId, project: 'Mentoria AdsBorba', stage: 'booking' as const, source: 'Instagram' as const,
    product: '', campaign: '', ownerId: 'sdr', sdrId: 'sdr', closerId: 'closer', value: 0,
    tags: [], notes: '', createdAt: at, updatedAt: at, history: [], attachments: [], fields: {},
  });
  s.deals = [card('d1', 'c1', '2026-11-19T20:00:00.000Z'), card('d2', 'c2', '2026-12-02T23:00:00.000Z')];
  s.meetings = [
    {id: 'm1', createdAt: '2026-11-19T20:10:00.000Z', title: 'Call', dealId: 'd1', ownerId: 'closer', start: '2026-11-20T13:00:00.000Z', duration: 60, notes: '', status: 'Agendada', link: ''},
    {id: 'm2', createdAt: '2026-12-02T23:10:00.000Z', title: 'Call', dealId: 'd2', ownerId: 'closer', start: '2026-12-03T01:30:00.000Z', duration: 60, notes: '', status: 'Agendada', link: ''},
  ];
  s.sales = [];
  return s;
}

const zerar = (s: State, ids: {cards: string[]; calls: string[]}, em: string) =>
  mutateState(s, {type: 'reset.metricas', payload: {em, cards: ids.cards, calls: ids.calls, tasks: [], followups: []}}, dono, false);

test('o reset tira o card da tela e guarda a data de início', () => {
  const depois = zerar(comDoisCards(), {cards: ['d1'], calls: ['m1']}, '2026-11-26T02:45:00.000Z');
  assert.equal(depois.reset?.em, '2026-11-26T02:45:00.000Z');
  const naTela = semArquivados(depois);
  assert.deepEqual(naTela.deals.map((d) => d.id), ['d2']);
  assert.deepEqual(naTela.meetings.map((m) => m.id), ['m2']);
});

test('UM RESET NOVO NÃO DESARQUIVA O ANTERIOR', () => {
  // 26/11: sai o card de novembro. 02/12: sai o de dezembro.
  const primeiro = zerar(comDoisCards(), {cards: ['d1'], calls: ['m1']}, '2026-11-26T02:45:00.000Z');
  const segundo = zerar(primeiro, {cards: ['d2'], calls: ['m2']}, '2026-12-03T00:33:46.000Z');

  assert.deepEqual([...(segundo.reset?.cards ?? [])].sort(), ['d1', 'd2'], 'os dois ficam na lista');
  assert.deepEqual([...(segundo.reset?.calls ?? [])].sort(), ['m1', 'm2']);
  assert.equal(segundo.reset?.em, '2026-12-03T00:33:46.000Z', 'a data é a do reset mais novo');
  const naTela = semArquivados(segundo);
  assert.deepEqual(naTela.deals, [], 'nenhum card volta para a tela');
  assert.deepEqual(naTela.meetings, [], 'nenhuma call volta');
});

test('o mesmo id duas vezes não duplica na lista', () => {
  const primeiro = zerar(comDoisCards(), {cards: ['d1'], calls: ['m1']}, '2026-11-26T02:45:00.000Z');
  const segundo = zerar(primeiro, {cards: ['d1', 'd2'], calls: ['m1']}, '2026-12-03T00:33:46.000Z');
  assert.deepEqual([...(segundo.reset?.cards ?? [])].sort(), ['d1', 'd2']);
  assert.deepEqual(segundo.reset?.calls, ['m1']);
});

test('desfazer devolve TUDO, de todos os resets', () => {
  const primeiro = zerar(comDoisCards(), {cards: ['d1'], calls: ['m1']}, '2026-11-26T02:45:00.000Z');
  const segundo = zerar(primeiro, {cards: ['d2'], calls: ['m2']}, '2026-12-03T00:33:46.000Z');
  const desfeito = mutateState(segundo, {type: 'reset.desfazer', payload: {}}, dono, false);
  assert.equal(desfeito.reset, undefined);
  assert.deepEqual(semArquivados(desfeito).deals.map((d) => d.id), ['d1', 'd2']);
});

test('card com venda ativa nunca é arquivado', () => {
  const s = comDoisCards();
  s.sales = [{
    id: 'v1', dealId: 'd2', project: 'Mentoria AdsBorba', amount: 459000, status: 'Ativa',
  } as unknown as State['sales'][number]];
  assert.throws(
    () => zerar(s, {cards: ['d2'], calls: []}, '2026-12-03T00:33:46.000Z'),
    /venda ativa/i,
    'dinheiro que entrou não sai da tela',
  );
});

// 14/12/2026: depois do reset, o Kaio (Administrador, não dono) não salvava
// lead de quem já tinha passado pelo CRM. Sem "usar existente" dava repetido
// de um card que ele não via; com ele, "sem permissão" (o card arquivado era
// de outro SDR).
function comKaio(): {s: State; kaio: Actor} {
  const s = comDoisCards();
  s.contacts[0].phone = '+55 33 99999-1111';
  s.contacts[1].phone = '+55 33 99999-2222';
  s.members.push({...s.members[0], id: 'kaio', name: 'Kaio', email: 'kaio@exemplo.com', role: 'Administrador', projects: ['Mentoria AdsBorba']} as never);
  s.reset = {em: '2026-12-14T03:00:00.000Z', cards: ['d1'], calls: [], tasks: [], followups: []};
  const kaio = {id: 'kaio', name: 'Kaio', role: 'Administrador', isOwner: false, finance: false, allLeads: false, export: false, projects: ['Mentoria AdsBorba']} as unknown as Actor;
  return {s, kaio};
}
const novoLead = (phone: string, reuseContact?: boolean) => ({type: 'lead.save', payload: {project: 'Mentoria AdsBorba', name: 'Lead de volta', phone, source: 'WhatsApp', stage: 'conversation', notes: 'pré-qualificação', ...(reuseContact === undefined ? {} : {reuseContact})}}) as never;

test('contato só com card arquivado: lead novo salva, com ou sem "usar existente", e reaproveita o contato', () => {
  for (const reuse of [undefined, false, true]) {
    const {s, kaio} = comKaio();
    const r = mutateState(s, novoLead('+55 33 99999-1111', reuse), kaio);
    const novo = r.deals.find((d) => !['d1', 'd2'].includes(d.id))!;
    assert.equal(novo.contactId, 'c1');
    assert.equal(r.contacts.length, 2);
    assert.equal(r.contacts.find((c) => c.id === 'c1')!.name, 'Lead de volta');
    assert.deepEqual(r.reset!.cards, ['d1'], 'o card antigo continua arquivado');
  }
});

test('contato com card ATIVO de outra pessoa continua protegido', () => {
  const {s, kaio} = comKaio();
  assert.throws(() => mutateState(s, novoLead('+55 33 99999-2222'), kaio), /Já existe um contato/);
  assert.throws(() => mutateState(comKaio().s, novoLead('+55 33 99999-2222', true), kaio), /sem permissão/);
});

test('lead com telefone que ninguém tem continua salvando', () => {
  const {s, kaio} = comKaio();
  const r = mutateState(s, novoLead('+55 11 90000-0001'), kaio);
  assert.equal(r.deals.length, 3);
});
