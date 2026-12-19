// Telefone duplicado: os quatro desfechos.
//
// O que se testa aqui não é o regex: é a DECISÃO. Cadastrar de novo um lead
// que está vivo no pipeline é o erro caro (dois cards, duas ligações, dois
// SDRs disputando a mesma pessoa), e é o único caso que bloqueia.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chaveDoTelefone, mesmoTelefone, normalizarTelefone, telefoneJaCadastrado} from '../lib/telefone';
import {emptyState} from '../lib/crm';
import type {Deal, State, Stage} from '../lib/crm';

test('o mesmo número escrito de seis formas é o mesmo número', () => {
  const formas = ['(11) 98877-6655', '11988776655', '+55 11 98877 6655', '5511988776655', '011 98877 6655', '55 (11) 98877-6655'];
  for (const f of formas) assert.equal(chaveDoTelefone(f), '1188776655', f);
  for (const f of formas) assert.ok(mesmoTelefone(f, '11988776655'), f);
});

test('o nono dígito não separa o mesmo telefone', () => {
  // Cadastro antigo (sem o 9) e novo (com o 9) da mesma pessoa.
  assert.ok(mesmoTelefone('(11) 8877-6655', '(11) 98877-6655'));
});

test('telefone fixo e DDI estrangeiro continuam comparáveis', () => {
  assert.equal(normalizarTelefone('(11) 3333-4444'), '551133334444');
  assert.equal(normalizarTelefone('+351 912 345 678'), '55351912345678', 'sem DDI 55 ele é tratado como nacional com prefixo');
});

test('o que não é telefone não vira chave', () => {
  for (const lixo of ['', '   ', 'abc', '123', '0000000', null, undefined]) {
    assert.equal(chaveDoTelefone(lixo as string), '', String(lixo));
  }
  assert.equal(mesmoTelefone('', ''), false, 'vazio não casa com vazio');
});

function cenario(stage: Stage, telefone = '(11) 98877-6655'): State {
  const s = emptyState({userId: 'dono', displayName: 'Gui', email: 'g@x.com'});
  s.members.push({id: 'kaio', name: 'SDR Sênior', email: 'k@x.com', role: 'SDR', funcao: 'SDR', active: true, allLeads: false, finance: false, export: false, projects: ['Meu projeto']});
  s.contacts.push({id: 'c1', project: 'Meu projeto', name: 'Matheus Silva', company: '', email: '', phone: telefone, instagram: ''});
  s.deals.push({...({} as Deal), id: 'd1', contactId: 'c1', project: 'Meu projeto', stage, ownerId: 'kaio', sdrId: 'kaio', closerId: '', value: 0, lossReason: stage === 'lost' ? 'Sem caixa agora' : ''});
  return s;
}

test('lead vivo no pipeline BLOQUEIA o cadastro e diz com quem está', () => {
  for (const etapa of ['conversation', 'booking', 'scheduled', 'followup'] as Stage[]) {
    const d = telefoneJaCadastrado(cenario(etapa), '11988776655');
    assert.ok(d, etapa);
    assert.equal(d!.caso, 'vivo');
    assert.equal(d!.bloqueia, true);
    assert.match(d!.mensagem, /Matheus Silva/);
    assert.match(d!.mensagem, /SDR Sênior/);
  }
});

test('quem já comprou não bloqueia: cliente que volta é oportunidade nova', () => {
  const d = telefoneJaCadastrado(cenario('won'), '(11) 98877-6655');
  assert.equal(d?.caso, 'cliente');
  assert.equal(d?.bloqueia, false);
  assert.match(d!.mensagem, /já comprou/);
});

test('perdido avisa o motivo e deixa cadastrar', () => {
  const d = telefoneJaCadastrado(cenario('lost'), '11988776655');
  assert.equal(d?.caso, 'perdido');
  assert.equal(d?.bloqueia, false);
  assert.match(d!.mensagem, /Sem caixa agora/);
});

test('na lixeira, a saída é restaurar', () => {
  const s = cenario('conversation');
  s.lixeira = [{...s.deals[0], deletedAt: new Date().toISOString()}];
  s.deals = [];
  const d = telefoneJaCadastrado(s, '11988776655');
  assert.equal(d?.caso, 'lixeira');
  assert.equal(d?.bloqueia, false);
  assert.match(d!.mensagem, /restaurar|Restaurar/);
});

test('o lead vivo manda mais do que o ganho e do que a lixeira', () => {
  const s = cenario('won');
  s.deals.push({...s.deals[0], id: 'd2', stage: 'scheduled'});
  s.lixeira = [{...s.deals[0], id: 'd3'}];
  assert.equal(telefoneJaCadastrado(s, '11988776655')?.caso, 'vivo');
});

test('editar o próprio lead não acusa duplicado', () => {
  const s = cenario('conversation');
  assert.equal(telefoneJaCadastrado(s, '11988776655', 'd1'), null);
});

test('telefone que não existe no CRM não acusa nada', () => {
  assert.equal(telefoneJaCadastrado(cenario('conversation'), '(21) 97777-1111'), null);
  assert.equal(telefoneJaCadastrado(null, '11988776655'), null);
});
