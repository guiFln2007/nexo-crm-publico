// O resumo das 22h e o fuso do corte das métricas.
//
// Duas coisas aqui erram calado e só aparecem em produção:
//
//   1. A HORA. O cron dispara às 01:00 UTC, que é 22:00 em Brasília do DIA
//      ANTERIOR em UTC. Um `new Date().toISOString().slice(0,10)` dentro do
//      resumo mandaria para todo mundo o número de um dia que mal começou.
//   2. O FUSO DO CORTE. `localParaIso` existe para que "14/12 00:00" digitado
//      na tela vire `2026-12-14T03:00:00Z`, e não meia-noite UTC — três horas
//      de leads entrando na contagem que o dono mandou ficar de fora.
import test from 'node:test';
import assert from 'node:assert/strict';
import {isoParaLocal, localParaIso} from '../lib/reset';
import {diaNoFuso, montarResumos} from '../lib/resumo-diario';
import {emptyState, type Actor, type State} from '../lib/crm';

const dono: Actor = {
  id: 'dono', name: 'Dona do CRM', email: 'dona@exemplo.com', role: 'Administrador',
  isOwner: true, finance: true, allLeads: true, export: true, projects: ['Mentoria AdsBorba'],
} as unknown as Actor;

test('as 22h de Brasília caem no dia certo, e não no dia seguinte em UTC', () => {
  // 15/12 01:00 UTC === 14/12 22:00 em São Paulo. O resumo é do dia 14.
  assert.equal(diaNoFuso(Date.parse('2026-12-15T01:00:00.000Z')), '2026-12-14');
  // E a virada de Brasília (03:00 UTC) já é o dia novo.
  assert.equal(diaNoFuso(Date.parse('2026-12-15T03:00:00.000Z')), '2026-12-15');
});

test('meia-noite de Brasília vira 03:00 UTC, ida e volta', () => {
  assert.equal(localParaIso('2026-12-14T00:00'), '2026-12-14T03:00:00.000Z');
  assert.equal(isoParaLocal('2026-12-14T03:00:00.000Z'), '2026-12-14T00:00');
  // Não é meia-noite UTC: isso deixaria 3h de leads dentro da contagem.
  assert.notEqual(localParaIso('2026-12-14T00:00'), '2026-12-14T00:00:00.000Z');
});

/** Estado com um SDR, um closer e um lead criado no dia do resumo. */
function comEquipe(dia: string): State {
  const s = emptyState({userId: 'dono', displayName: 'Dona do CRM', email: 'dona@exemplo.com'});
  s.settings.timezone = 'America/Sao_Paulo';
  s.members = [
    {id: 'dono', name: 'Dona do CRM', email: 'dona@exemplo.com', role: 'Administrador', active: true},
    {id: 'sdr1', name: 'João', email: 'joao@exemplo.com', role: 'SDR', active: true},
    {id: 'cl1', name: 'Matheus', email: 'matheus@exemplo.com', role: 'Closer', active: true},
    {id: 'fora', name: 'Quem saiu', email: 'saiu@exemplo.com', role: 'Closer', active: false},
  ] as unknown as State['members'];
  s.contacts = [{id: 'c1', project: 'Mentoria AdsBorba', name: 'Lead do dia'}] as unknown as State['contacts'];
  s.deals = [{
    id: 'd1', contactId: 'c1', project: 'Mentoria AdsBorba', stage: 'scheduled',
    ownerId: 'sdr1', sdrId: 'sdr1', closerId: 'cl1', value: 0, tags: [], notes: '',
    createdAt: `${dia}T12:00:00.000Z`, updatedAt: `${dia}T12:00:00.000Z`, history: [],
  }] as unknown as State['deals'];
  s.meetings = [{
    id: 'm1', dealId: 'd1', ownerId: 'cl1', title: 'Call',
    createdAt: `${dia}T12:05:00.000Z`, start: `${dia}T18:00:00.000Z`, duration: 60, status: 'Agendada',
  }] as unknown as State['meetings'];
  return s;
}

test('cada papel recebe a sua linha, e quem saiu não recebe nada', () => {
  const dia = '2026-12-14';
  const resumos = montarResumos(comEquipe(dia), [], dia);
  const porEmail = Object.fromEntries(resumos.map((r) => [r.email, r]));

  // O SDR vê lead novo e call marcada.
  assert.ok(porEmail['joao@exemplo.com'], 'o SDR precisa receber');
  assert.match(porEmail['joao@exemplo.com'].texto, /1 lead novo/);
  assert.match(porEmail['joao@exemplo.com'].texto, /call marcada/);

  // O dono vê o total da equipe.
  assert.ok(porEmail['dona@exemplo.com'], 'o dono precisa receber');
  assert.match(porEmail['dona@exemplo.com'].texto, /Equipe:/);

  // Membro desativado está fora, mesmo tendo e-mail no cadastro.
  assert.equal(porEmail['saiu@exemplo.com'], undefined);

  // O título diz o dia, no formato que cabe na bandeja do celular.
  assert.equal(porEmail['joao@exemplo.com'].titulo, 'Seu dia · 14/12');
});

test('o corte das métricas vale no resumo: lead de antes da data não conta', () => {
  const dia = '2026-12-14';
  const s = comEquipe(dia);
  // Corte amanhã: nada do dia 14 entra na contagem.
  (s as unknown as {reset: {em: string; cards: string[]; calls: string[]; tasks: string[]; followups: string[]}}).reset = {
    em: '2026-12-15T03:00:00.000Z', cards: [], calls: [], tasks: [], followups: [],
  };
  const resumos = montarResumos(s, [], dia);
  const joao = resumos.find((r) => r.email === 'joao@exemplo.com');
  // Ou o SDR não recebe nada, ou recebe zerado — o que não pode é o resumo
  // contar um lead que o painel não conta.
  if (joao) assert.doesNotMatch(joao.texto, /1 lead novo/);
});

test('dia sem movimento nenhum não vira notificação', () => {
  const s = comEquipe('2026-12-14');
  s.deals = [];
  s.meetings = [];
  const resumos = montarResumos(s, [], '2026-12-14');
  assert.equal(resumos.find((r) => r.email === 'joao@exemplo.com'), undefined);
});
