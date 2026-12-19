// Closer desativado deixa call marcada para trás.
//
// Desativar tira a pessoa do login, das listas e da agenda. O lead dela, não:
// ele continua em "Call marcada", com uma call no nome de quem não trabalha
// mais aqui, e sem marca nenhuma fica parado até alguém reparar.
//
// A escolha aqui foi NÃO redistribuir: closer se escolhe com conhecimento da
// operação, e um rodízio automático mandaria lead quente para a agenda errada.
// O que entra é a etiqueta, que faz o card saltar no quadro do admin.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mutateState} from '../lib/commands';
import {AVISO_CLOSER_SAIU, emptyState, type Actor, type State} from '../lib/crm';

const dono: Actor = {
  id: 'dono', name: 'Dona do CRM', email: 'dona@exemplo.com', role: 'Administrador',
  isOwner: true, finance: true, allLeads: true, export: true, projects: ['Mentoria AdsBorba'],
} as unknown as Actor;

function comCloserECards(): State {
  const s = emptyState({userId: 'dono', displayName: 'Dona do CRM', email: 'dona@exemplo.com'});
  s.projects = ['Mentoria AdsBorba'];
  s.members = [
    {id: 'dono', name: 'Dona do CRM', email: 'dona@exemplo.com', role: 'Administrador', active: true, projects: ['Mentoria AdsBorba']},
    {id: 'cl1', name: 'Felipe', email: 'felipe@exemplo.com', role: 'Closer', active: true, projects: ['Mentoria AdsBorba']},
  ] as unknown as State['members'];
  s.contacts = [
    {id: 'c1', project: 'Mentoria AdsBorba', name: 'Lead com call'},
    {id: 'c2', project: 'Mentoria AdsBorba', name: 'Lead ganho'},
  ] as unknown as State['contacts'];
  /* `tags` e `history` são criados DENTRO do molde, a cada chamada: num objeto
     `base` espalhado com `...` os dois arrays iriam por referência, e um
     `push` no card de um apareceria no card do outro — foi assim que a
     primeira versão deste teste acusou a etiqueta no lead ganho. */
  const card = (id: string, contactId: string, stage: string) => ({
    id, contactId, stage, project: 'Mentoria AdsBorba', closerId: 'cl1',
    value: 0, tags: [] as string[], notes: '', history: [],
    createdAt: '2026-12-14T12:00:00.000Z', updatedAt: '2026-12-14T12:00:00.000Z',
  });
  s.deals = [card('d1', 'c1', 'scheduled'), card('d2', 'c2', 'won')] as unknown as State['deals'];
  return s;
}

/** O payload que a tela manda ao desativar alguém. */
const desativar = {id: 'cl1', name: 'Felipe', email: 'felipe@exemplo.com', role: 'Closer', active: false, projects: ['Mentoria AdsBorba']};

test('desativar o closer marca o lead em call marcada, e não mexe no ganho', () => {
  const s = comCloserECards();
  const depois = mutateState(s, {type: 'member.save', payload: desativar}, dono) as State;

  const comCall = depois.deals.find((d) => d.id === 'd1')!;
  assert.ok(comCall.tags.includes(AVISO_CLOSER_SAIU), 'o lead em call marcada precisa da etiqueta');

  // Lead ganho é dinheiro que entrou: não há o que remarcar nele.
  const ganho = depois.deals.find((d) => d.id === 'd2')!;
  assert.equal(ganho.tags.includes(AVISO_CLOSER_SAIU), false);
});

test('o lead NÃO é redistribuído: o closer continua no card', () => {
  const s = comCloserECards();
  const depois = mutateState(s, {type: 'member.save', payload: desativar}, dono) as State;
  const comCall = depois.deals.find((d) => d.id === 'd1')!;
  assert.equal(comCall.closerId, 'cl1', 'quem remarca é o admin, na mão');
  assert.equal(comCall.stage, 'scheduled', 'a etapa não muda sozinha');
});

test('salvar de novo não duplica a etiqueta', () => {
  const s = comCloserECards();
  const uma = mutateState(s, {type: 'member.save', payload: desativar}, dono) as State;
  const duas = mutateState(uma, {type: 'member.save', payload: desativar}, dono) as State;
  const tags = duas.deals.find((d) => d.id === 'd1')!.tags.filter((t) => t === AVISO_CLOSER_SAIU);
  assert.equal(tags.length, 1);
});

test('editar alguém que continua ativo não marca nada', () => {
  const s = comCloserECards();
  const depois = mutateState(s, {type: 'member.save', payload: {...desativar, active: true}}, dono) as State;
  assert.equal(depois.deals.find((d) => d.id === 'd1')!.tags.includes(AVISO_CLOSER_SAIU), false);
});
