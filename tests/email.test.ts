// A fila de e-mail, sem rede e sem Resend.
//
// O que precisa ser verdade aqui não é "o HTML está bonito": é que nenhuma
// mensagem se perca e que nenhuma saia duas vezes. As duas coisas só aparecem
// nos caminhos ruins — chave ausente, Resend recusando, cron rodando duas
// vezes no mesmo minuto —, e nenhum deles dá para reproduzir chamando o
// Resend de verdade.
import test from 'node:test';
import assert from 'node:assert/strict';
import {bancoDeMentira} from './banco-de-mentira.mjs';
import {definir} from './stub-workers.mjs';

const banco = bancoDeMentira();
definir('DB', banco.binding);
definir('RESEND_API_KEY', 're_de_mentira');
definir('RESEND_FROM', 'Nexo CRM <avisos@mail.exemplo.com.br>');

const email = await import('../lib/email');

/** Troca o entregador por um dublê e devolve a lista de chaves que ele viu. */
function dubleQue(...respostas: ({ok: true} | {ok: false; motivo: string})[]) {
  let i = 0;
  const chamadas: string[] = [];
  email.usarEntregador(async (m) => {
    chamadas.push(m.chave);
    return respostas[Math.min(i++, respostas.length - 1)];
  });
  return chamadas;
}

const msg = (chave: string, para = 'closer@equipe.com') => ({
  chave, tipo: 'convite', para, assunto: 'Assunto', html: '<p>oi</p>', texto: 'oi',
});

test('mensagem nova sai na hora e fica como enviada', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  const r = await email.enviar(msg('convite:abc'));
  assert.equal(r.estado, 'enviado');
  assert.equal(chamadas.length, 1);
  assert.equal(banco.emails[0].estado, 'enviado');
  assert.ok(banco.emails[0].enviado_em);
});

test('a mesma chave nunca manda dois e-mails', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  await email.enviar(msg('lembrete:call-1'));
  const segunda = await email.enviar(msg('lembrete:call-1'));
  assert.equal(segunda.estado, 'repetido');
  assert.equal(chamadas.length, 1, 'o entregador foi chamado uma vez só');
  assert.equal(banco.emails.length, 1);
});

test('sem chave do Resend a mensagem fica na fila, e não se perde', async () => {
  banco.limpar();
  dubleQue({ok: false, motivo: 'RESEND_API_KEY ausente'});
  const r = await email.enviar(msg('convite:xyz'));
  assert.equal(r.estado, 'pendente');
  assert.equal(banco.emails[0].estado, 'pendente');
  assert.equal(banco.emails[0].tentativas, 1);
  assert.ok(banco.emails[0].proxima_em, 'ficou marcada para tentar de novo');
});

test('o cron reenvia o que ficou para trás', async () => {
  banco.limpar();
  dubleQue({ok: false, motivo: 'Resend 403: domain not verified'});
  await email.enviar(msg('call:1'));
  assert.equal(banco.emails[0].estado, 'pendente');

  // A chave entrou e o domínio foi verificado: a rodada seguinte entrega.
  banco.emails[0].proxima_em = null;
  dubleQue({ok: true});
  const r = await email.drenarFila();
  assert.deepEqual(r, {tentadas: 1, enviadas: 1, pendentes: 0, desistidas: 0});
  assert.equal(banco.emails[0].estado, 'enviado');
});

test('a fila só mexe em quem já venceu a espera', async () => {
  banco.limpar();
  dubleQue({ok: false, motivo: 'fora do ar'});
  await email.enviar(msg('call:3'));
  const chamadas = dubleQue({ok: true});
  const r = await email.drenarFila();
  assert.equal(r.tentadas, 0, 'a espera ainda não venceu');
  assert.equal(chamadas.length, 0);
});

test('depois de seis tentativas desiste, guarda o motivo e dá para retomar', async () => {
  banco.limpar();
  dubleQue({ok: false, motivo: 'Resend 403: domínio não verificado'});
  await email.enviar(msg('call:2'));
  for (let i = 0; i < 6; i += 1) {
    banco.emails[0].proxima_em = null;
    await email.drenarFila();
  }
  assert.equal(banco.emails[0].estado, 'desistiu');
  assert.match(String(banco.emails[0].erro), /não verificado/);

  const r = await email.retomarDesistidas();
  assert.equal(r.retomadas, 1);
  assert.equal(banco.emails[0].estado, 'pendente');
  assert.equal(banco.emails[0].tentativas, 0);
});

test('endereço sem arroba não entra na fila nem chama o Resend', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  for (const ruim of ['', '   ', 'sem-arroba']) {
    const r = await email.enviar(msg('convite:sem', ruim));
    assert.equal(r.estado, 'sem-destinatario', `recusou "${ruim}"`);
  }
  assert.equal(banco.emails.length, 0);
  assert.equal(chamadas.length, 0);
});

test('o estado da tela conta o que está na fila', async () => {
  banco.limpar();
  dubleQue({ok: true});
  await email.enviar(msg('a'));
  dubleQue({ok: false, motivo: 'Resend 403: domain not verified'});
  await email.enviar({...msg('b'), tipo: 'call', para: 'outro@equipe.com'});

  const e = await email.estadoDoEmail();
  assert.equal(e.temChave, true);
  assert.equal(e.enviados, 1);
  assert.equal(e.pendentes, 1);
  assert.equal(e.desistidos, 0);
  assert.equal(e.dominio, 'mail.exemplo.com.br');
  assert.match(String(e.ultimoErro), /domain not verified/);
  assert.equal(e.recentes.length, 2);
});

test('endereço de teste não chega no Resend, e fica registrado', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  const r = await email.enviar(msg('call:auditoria', 'auditoria+closer@nexo.local'));
  assert.equal(r.estado, 'endereco-de-teste');
  assert.equal(chamadas.length, 0, 'o Resend nem foi chamado');
  assert.equal(banco.emails[0].estado, 'teste');
  // E não conta como pendente: não há o que reenviar.
  const e = await email.estadoDoEmail();
  assert.equal(e.pendentes, 0);
  assert.equal(e.enviados, 0);
  /* E a linha fica SEM O CORPO: é o que impede o convite de um teste de ser
     reenviado depois. Por isso quem precisa conferir o link de um convite tem
     de pegá-lo na resposta da API, não na fila. */
  assert.equal(banco.emails[0].html, '');
});

test('o anexo do convite de calendário atravessa a fila inteiro', async () => {
  banco.limpar();
  dubleQue({ok: false, motivo: 'fora do ar'});
  await email.enviar({
    ...msg('call:ics'), tipo: 'call marcada',
    anexo: {nome: 'call.ics', tipo: 'text/calendar; method=REQUEST', conteudoBase64: email.base64('BEGIN:VCALENDAR')},
  });
  banco.emails[0].proxima_em = null;

  let recebido: {nome: string; tipo: string; conteudoBase64: string} | undefined;
  email.usarEntregador(async (m) => {recebido = m.anexo; return {ok: true};});
  await email.drenarFila();
  assert.equal(recebido?.nome, 'call.ics');
  assert.match(String(recebido?.tipo), /method=REQUEST/);
  assert.equal(Buffer.from(String(recebido?.conteudoBase64), 'base64').toString('utf8'), 'BEGIN:VCALENDAR');
});
