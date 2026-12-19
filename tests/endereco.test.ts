// Nenhum e-mail de produção pode levar link para a máquina de quem programou.
//
// Em 26/11 o "Esqueci minha senha" em produção mandou
// `http://127.0.0.1:5173/definir-senha?token=…` para o dono do CRM. O link não
// abre em lugar nenhum, e quem recebe conclui que o sistema está quebrado.
//
// A causa foi um padrão escrito no código de uma rota (`base ||
// "http://127.0.0.1:5173"`) com uma variável que nunca existiu nos segredos do
// Worker. Este teste existe para falhar antes de aquilo voltar: ele exercita o
// caminho de verdade (a fila de `lib/email`) com o ambiente de produção
// montado, e cobra o endereço publicado em TODOS os e-mails que o CRM manda.
import test from 'node:test';
import assert from 'node:assert/strict';
import {bancoDeMentira} from './banco-de-mentira.mjs';
import {definir} from './stub-workers.mjs';
import type {Contact, Deal, Member} from '../lib/crm';

const HOST = 'nexo-crm.nexoborba.workers.dev';
const banco = bancoDeMentira();
definir('DB', banco.binding);
definir('RESEND_API_KEY', 're_de_mentira');
definir('RESEND_FROM', 'Nexo CRM <nexo@mail.exemplo.com.br>');
// `APP_PUBLIC_HOST` é o que diz "este Worker é o publicado".
definir('APP_PUBLIC_HOST', HOST);

const endereco = await import('../lib/endereco');
const email = await import('../lib/email');
const {montarEmailDaCall} = await import('../lib/email-call');
const {corpoDoLembrete} = await import('../lib/email-lembrete');
const {emptyState} = await import('../lib/crm');

const LOCAIS = /(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i;

test('em produção, endereço local nunca vira link', () => {
  // Mesmo que alguém configure errado, e mesmo que o pedido venha do local.
  definir('APP_URL', 'http://127.0.0.1:5173');
  assert.equal(endereco.enderecoPublico(new Request('http://127.0.0.1:5173/api/auth')), `https://${HOST}`);
  definir('APP_URL', undefined);
  assert.equal(endereco.enderecoPublico(new Request('http://localhost:5173/api/auth')), `https://${HOST}`);
  assert.equal(endereco.enderecoPublico(), `https://${HOST}`);
  assert.equal(endereco.hostPublico(), HOST);
});

test('APP_URL de verdade manda, se existir', () => {
  definir('APP_URL', 'https://crm.adsborba.com/');
  assert.equal(endereco.enderecoPublico(), 'https://crm.adsborba.com', 'sem a barra no fim');
  definir('APP_URL', undefined);
});

test('o e-mail que entra na fila já vai com o link trocado', async () => {
  banco.limpar();
  email.usarEntregador(async () => ({ok: true}));
  await email.enviar({
    chave: `reset:${Date.now()}`, tipo: 'redefinir senha', para: 'dono@mail.exemplo.com.br', // endereço de verdade: @example.org é barrado antes do Resend
    assunto: 'Redefinir sua senha',
    html: '<a href="http://127.0.0.1:5173/definir-senha?token=abc">Definir senha</a>',
    texto: 'Abra http://localhost:5173/definir-senha?token=abc',
  });
  const linha = banco.emails.at(-1)!;
  assert.ok(!LOCAIS.test(linha.html), `o html saiu com endereço local: ${linha.html}`);
  assert.ok(!LOCAIS.test(linha.texto), `o texto saiu com endereço local: ${linha.texto}`);
  assert.match(linha.html, new RegExp(`https://${HOST}/definir-senha\\?token=abc`));
  assert.match(linha.texto, new RegExp(`https://${HOST}/definir-senha\\?token=abc`));
});

test('nenhum dos e-mails de call leva endereço local', () => {
  const state = emptyState({userId: 'dono', displayName: 'Gui', email: 'g@x.com'});
  const closer: Member = {id: 'caio', name: 'Closer Sênior', email: 'caio@equipe.com', role: 'Closer', funcao: 'Closer', active: true, allLeads: false, finance: false, export: false, projects: ['Meu projeto']};
  const sdr: Member = {...closer, id: 'kaio', name: 'SDR Sênior', email: 'kaio@equipe.com', role: 'SDR', funcao: 'SDR'};
  const contato: Contact = {id: 'c1', project: 'Meu projeto', name: 'Matheus Silva', company: '', email: 'm@x.com', phone: '11988776655', instagram: '@m'};
  const deal = {...({} as Deal), id: 'd1', contactId: 'c1', project: 'Meu projeto', stage: 'scheduled' as const, sdrId: 'kaio', closerId: 'caio', value: 0};
  const meeting = {id: 'm1', title: 'Call', dealId: 'd1', ownerId: 'caio', start: '2026-11-26T18:00:00.000Z', duration: 45, notes: '', status: 'Agendada' as const, link: ''};
  state.members.push(closer, sdr); state.contacts.push(contato);

  for (const tipo of ['marcada', 'remarcada', 'cancelada'] as const) {
    const e = montarEmailDaCall({state, meeting, deal, contato, closer, sdr, tipo, host: endereco.hostPublico()})!;
    for (const [onde, texto] of [['html', e.html], ['texto', e.texto], ['ics', e.ics]] as const) {
      assert.ok(!LOCAIS.test(texto), `call ${tipo}: ${onde} com endereço local`);
      assert.ok(texto.includes(HOST), `call ${tipo}: ${onde} sem o endereço publicado`);
    }
  }

  const l = corpoDoLembrete({
    meetingId: 'm1', start: meeting.start, duracao: 45, closerEmail: closer.email,
    closerNome: closer.name, leadNome: contato.name, sdrNome: sdr.name,
    leadTelefone: contato.phone, dealId: 'd1', link: '',
  }, endereco.hostPublico());
  assert.ok(!LOCAIS.test(l.html) && !LOCAIS.test(l.texto), 'o lembrete saiu com endereço local');
  assert.ok(l.html.includes(HOST));
});

test('fora de produção o endereço local continua sendo o certo', async () => {
  // Sem `APP_PUBLIC_HOST` é a máquina de quem está programando: ali o link
  // local é o único que abre a tela.
  definir('APP_PUBLIC_HOST', undefined);
  assert.equal(endereco.enderecoPublico(new Request('http://127.0.0.1:5173/api/auth')), 'http://127.0.0.1:5173');
  assert.equal(endereco.corrigirLinksLocais('http://127.0.0.1:5173/x').trocou, 0, 'nada a corrigir fora de produção');
  definir('APP_PUBLIC_HOST', HOST);
});
