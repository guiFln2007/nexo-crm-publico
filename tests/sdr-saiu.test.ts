// SDR desativado deixa lead aberto para trás.
//
// Mesma regra do closer (closer-saiu.test.ts): não redistribui, etiqueta.
// Pega todo lead do SDR que ainda não fechou e não está na lixeira.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mutateState} from '../lib/commands';
import {AVISO_SDR_SAIU, emptyState, type Actor, type State} from '../lib/crm';

const dono: Actor = {
  id: 'dono', name: 'Dona do CRM', email: 'dona@exemplo.com', role: 'Administrador',
  isOwner: true, finance: true, allLeads: true, export: true, projects: ['Mentoria AdsBorba'],
} as unknown as Actor;

function comSdrECards(): State {
  const s = emptyState({userId: 'dono', displayName: 'Dona do CRM', email: 'dona@exemplo.com'});
  s.projects = ['Mentoria AdsBorba'];
  s.members = [
    {id: 'dono', name: 'Dona do CRM', email: 'dona@exemplo.com', role: 'Administrador', active: true, projects: ['Mentoria AdsBorba']},
    {id: 'sdr1', name: 'Caio', email: 'caio@exemplo.com', role: 'SDR', active: true, projects: ['Mentoria AdsBorba']},
  ] as unknown as State['members'];
  s.contacts = [] as unknown as State['contacts'];
  const card = (id: string, stage: string, extra: Record<string, unknown> = {}) => ({
    id, contactId: 'c' + id, stage, project: 'Mentoria AdsBorba', sdrId: 'sdr1', closerId: '',
    value: 0, tags: [] as string[], notes: '', history: [],
    createdAt: '2026-12-14T12:00:00.000Z', updatedAt: '2026-12-14T12:00:00.000Z', ...extra,
  });
  s.deals = [
    card('a', 'conversation'), card('b', 'followup'), card('c', 'won'), card('d', 'lost'),
    card('e', 'conversation', {deletedAt: '2026-12-01T00:00:00.000Z'}),
  ] as unknown as State['deals'];
  return s;
}

const desativar = {id: 'sdr1', name: 'Caio', email: 'caio@exemplo.com', role: 'SDR', active: false, projects: ['Mentoria AdsBorba']};
const tem = (s: State, id: string) => s.deals.find((d) => d.id === id)!.tags.includes(AVISO_SDR_SAIU);

test('desativar o SDR marca só os leads abertos dele', () => {
  const depois = mutateState(comSdrECards(), {type: 'member.save', payload: desativar}, dono) as State;
  assert.ok(tem(depois, 'a'));
  assert.ok(tem(depois, 'b'));
  assert.equal(tem(depois, 'c'), false, 'WIN não');
  assert.equal(tem(depois, 'd'), false, 'LOSS não');
  assert.equal(tem(depois, 'e'), false, 'lixeira não');
  assert.equal(depois.deals.find((d) => d.id === 'a')!.sdrId, 'sdr1', 'não redistribui');
});

test('salvar de novo não duplica a etiqueta', () => {
  const uma = mutateState(comSdrECards(), {type: 'member.save', payload: desativar}, dono) as State;
  const duas = mutateState(uma, {type: 'member.save', payload: desativar}, dono) as State;
  assert.equal(duas.deals.find((d) => d.id === 'a')!.tags.filter((t) => t === AVISO_SDR_SAIU).length, 1);
});
