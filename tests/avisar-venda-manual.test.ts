// O aviso da venda feita na mão: quem recebe e quando dispara.
import test from 'node:test';
import assert from 'node:assert/strict';
import {destinatarios, textoDaVendaManual, vendaManualQueEntrou} from '../lib/avisar-venda-manual';
import type {State} from '../lib/crm';

const base = (): State => ({
 ownerId: 'dono',
 members: [
  {id: 'dono', name: 'Dono da Silva', email: 'dono@nexo.local', active: true},
  {id: 'clo', name: 'Closer Souza', email: 'closer@nexo.local', active: true},
  {id: 'sdr', name: 'SDR Lima', email: 'sdr@nexo.local', active: true},
 ],
 contacts: [{id: 'c1', name: 'Lead Teste Pereira'}],
 deals: [{id: 'd1', contactId: 'c1', stage: 'call_done', product: 'Mentoria LTA', closerId: 'clo', sdrId: 'sdr', value: 0}],
 sales: [],
} as unknown as State);

test('WIN com valor dispara, para o dono e o closer, e mais ninguém', () => {
 const antes = base();
 const depois = structuredClone(antes);
 depois.deals[0].stage = 'won';
 depois.deals[0].value = 483447;
 const v = vendaManualQueEntrou(antes, depois);
 assert.ok(v);
 assert.equal(v.centavos, 483447);
 assert.deepEqual(destinatarios(depois, v.deal).sort(), ['closer@nexo.local', 'dono@nexo.local']);
 const t = textoDaVendaManual(depois, v);
 assert.match(t.titulo, /Mentoria LTA/);
 assert.match(t.texto, /4\.834,47/);
});

test('WIN sem valor não avisa', () => {
 const antes = base();
 const depois = structuredClone(antes);
 depois.deals[0].stage = 'won';
 assert.equal(vendaManualQueEntrou(antes, depois), null);
});

test('venda lançada na mão dispara', () => {
 const antes = base();
 antes.deals[0].stage = 'won';
 const depois = structuredClone(antes);
 depois.sales.push({id: 's1', dealId: 'd1', amount: 100000, status: 'Ativa'} as State['sales'][number]);
 const v = vendaManualQueEntrou(antes, depois);
 assert.equal(v?.tipo, 'lancada');
 assert.equal(v?.centavos, 100000);
});

test('dono que também é closer recebe um aviso só', () => {
 const s = base();
 s.deals[0].closerId = 'dono';
 assert.deepEqual(destinatarios(s, s.deals[0]), ['dono@nexo.local']);
});
