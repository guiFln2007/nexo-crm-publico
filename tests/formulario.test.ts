// A porta de entrada do formulário.
//
// O que se prova aqui é a decisão de QUEM recebe o aviso, e a recusa na porta.
// A gravação em si é o `lead.save` de sempre, que já tem os próprios testes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {avisoDoFormulario, leadExistente, lerEntrada, origemValida, quemAvisar} from '../lib/formulario';
import {emptyState, type State} from '../lib/crm';

function comEquipe(): State {
  const s = emptyState({userId: 'dono', displayName: 'Dona', email: 'dona@exemplo.com'});
  s.projects = ['Mentoria AdsBorba'];
  s.members = [
    {id: 'dono', name: 'Dona', email: 'dona@exemplo.com', role: 'Administrador', active: true, projects: ['Mentoria AdsBorba']},
    {id: 'sdr1', name: 'João', email: 'joao@exemplo.com', role: 'SDR', active: true, projects: ['Mentoria AdsBorba']},
    {id: 'sdr2', name: 'Caio', email: 'caio@exemplo.com', role: 'SDR', active: true, projects: ['Mentoria AdsBorba']},
    {id: 'sdr3', name: 'Quem saiu', email: 'saiu@exemplo.com', role: 'SDR', active: false, projects: ['Mentoria AdsBorba']},
    {id: 'adm', name: 'Kaio', email: 'kaio@exemplo.com', role: 'Administrador', funcao: 'SDR', active: true, projects: ['Mentoria AdsBorba']},
    {id: 'cl1', name: 'Matheus', email: 'matheus@exemplo.com', role: 'Closer', active: true, projects: ['Mentoria AdsBorba']},
  ] as unknown as State['members'];
  return s;
}

test('recusa na porta o que nasce morto', () => {
  assert.equal(lerEntrada({}).ok, false);
  assert.equal(lerEntrada({nome: 'A'}).ok, false, 'nome de uma letra não passa');
  // Sem telefone, e-mail nem @: não há como falar com a pessoa.
  const semContato = lerEntrada({nome: 'Fulano de Tal'});
  assert.equal(semContato.ok, false);
  assert.match(semContato.ok === false ? semContato.motivo : '', /telefone, e-mail ou Instagram/);
  assert.equal(lerEntrada({nome: 'Fulano', email: 'isso-nao-e-email'}).ok, false);
  assert.equal(lerEntrada({nome: 'Fulano', telefone: '11999998888'}).ok, true);
});

test('aceita os nomes de campo da página em inglês e em português', () => {
  const r = lerEntrada({name: 'Maria Silva', phone: '11988887777', source: 'Instagram', form: 'Isca do PDF'});
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.dados.nome, 'Maria Silva');
    assert.equal(r.dados.origem, 'Instagram');
    assert.equal(r.dados.formulario, 'Isca do PDF');
  }
});

test('lead novo avisa todos os SDRs ativos, e só eles', () => {
  const quem = quemAvisar(comEquipe(), null).map((m) => m.email).sort();
  assert.deepEqual(quem, ['caio@exemplo.com', 'joao@exemplo.com', 'kaio@exemplo.com']);
  // O closer não recebe lead de formulário, e quem saiu não recebe nada.
  assert.equal(quem.includes('matheus@exemplo.com'), false);
  assert.equal(quem.includes('saiu@exemplo.com'), false);
});

test('lead que já tem dono avisa só o dono', () => {
  const quem = quemAvisar(comEquipe(), 'sdr1');
  assert.equal(quem.length, 1);
  assert.equal(quem[0].email, 'joao@exemplo.com');
});

test('dono que saiu da equipe cai no rateio dos SDRs ativos', () => {
  const quem = quemAvisar(comEquipe(), 'sdr3').map((m) => m.email);
  assert.equal(quem.includes('saiu@exemplo.com'), false);
  assert.ok(quem.length >= 2, 'o aviso não pode sumir porque o dono saiu');
});

test('acha o lead de quem já está na base, pelo telefone escrito de outro jeito', () => {
  const s = comEquipe();
  s.contacts = [{id: 'c1', project: 'Mentoria AdsBorba', name: 'Maria', email: '', phone: '+55 (11) 98888-7777', instagram: ''}] as unknown as State['contacts'];
  s.deals = [{id: 'd1', contactId: 'c1', project: 'Mentoria AdsBorba', stage: 'conversation', sdrId: 'sdr1', tags: [], history: []}] as unknown as State['deals'];
  const achado = leadExistente(s, {nome: 'Maria', telefone: '11988887777'}, 'Mentoria AdsBorba');
  assert.equal(achado?.id, 'd1');
});

test('o texto do aviso diz o nome e de onde veio', () => {
  const a = avisoDoFormulario({nome: 'Maria Silva', telefone: '11988887777', formulario: 'Isca do PDF'}, false);
  assert.equal(a.texto, 'Maria Silva preencheu o formulário · Isca do PDF');
  assert.equal(a.titulo, 'Formulário preenchido');
  // Quem já era da base é notícia diferente de lead novo.
  assert.match(avisoDoFormulario({nome: 'Maria Silva', telefone: '1'}, true).titulo, /base/);
});

test('a origem vira um dos valores que o lead.save aceita', () => {
  // Era o bug no ar: "Formulário" não está na lista fechada do comando.
  assert.equal(origemValida('Formulário'), 'Site');
  assert.equal(origemValida(''), 'Site');
  assert.equal(origemValida(null), 'Site');
  assert.equal(origemValida('isca-pdf'), 'Site');
  // O que dá para reconhecer é reconhecido.
  assert.equal(origemValida('instagram'), 'Instagram');
  assert.equal(origemValida('IG'), 'Instagram');
  assert.equal(origemValida('zap'), 'WhatsApp');
  assert.equal(origemValida('TikTok'), 'TikTok');
  assert.equal(origemValida('indicacao de amigo'), 'Indicação');
  // E todo valor devolvido tem de ser aceito pelo comando.
  const aceitos = ['Instagram', 'WhatsApp', 'E-mail', 'TikTok', 'Indicação', 'Site'];
  for (const bruta of ['', 'x', 'Formulário', 'ig', 'zap', 'tiktok', 'mail', 'indica', 'Site']) {
    assert.ok(aceitos.includes(origemValida(bruta)), `${bruta} virou algo fora da lista`);
  }
});
