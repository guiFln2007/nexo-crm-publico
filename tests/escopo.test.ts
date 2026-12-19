import test from 'node:test';
import assert from 'node:assert/strict';
import {ehDownsell, ehMentoria, type ChavesDeLead} from '../lib/integracoes/escopo';

const leads = (emails: string[], fones: string[]): ChavesDeLead =>
 ({emails: new Set(emails), fones: new Set(fones)});

test('mentoria é a única linha que entra sem perguntar', () => {
 assert.equal(ehMentoria('MENTORIA'), true);
 for (const l of ['LTA', 'LTG', 'RATO_ADS', 'OUTROS', 'A_CLASSIFICAR'] as const) {
  assert.equal(ehMentoria(l), false, `${l} não pode entrar sozinha`);
 }
});

test('downsell é o comprador que já é lead, por e-mail ou por telefone', () => {
 // A chave do telefone são os DEZ últimos dígitos: é o que sobrevive a DDI,
 // zero à esquerda e nono dígito. '11999998888' guardado vira '1999998888'.
 const l = leads(['joana@exemplo.com'], ['1999998888']);
 assert.equal(ehDownsell({email: 'joana@exemplo.com'}, l), true);
 assert.equal(ehDownsell({email: 'JOANA@Exemplo.com  '}, l), true, 'caixa e espaço não contam');
 assert.equal(ehDownsell({phone: '+55 (11) 99999-8888'}, l), true, 'DDI e máscara não contam');
 assert.equal(ehDownsell({email: 'outro@exemplo.com'}, l), false);
 assert.equal(ehDownsell({phone: '11 3333-4444'}, l), false);
});

test('comprador sem contato nenhum nunca passa por downsell', () => {
 const l = leads(['joana@exemplo.com'], ['1199998888']);
 assert.equal(ehDownsell({}, l), false);
 assert.equal(ehDownsell({email: '', phone: ''}, l), false);
 // Telefone curto demais não vira chave: comparar por menos de dez dígitos
 // casaria gente diferente.
 assert.equal(ehDownsell({phone: '998888'}, leads([], ['998888'])), false);
});

test('pipeline vazio fecha a porta para todo low ticket', () => {
 const vazio = leads([], []);
 assert.equal(ehDownsell({email: 'quemquer@exemplo.com', phone: '11999998888'}, vazio), false);
});
