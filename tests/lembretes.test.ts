// O lembrete de 30 minutos.
//
// O risco aqui é um só, e é de mão dupla: a call que não recebe aviso, e o
// closer que recebe o mesmo aviso de minuto em minuto porque o cron roda de
// minuto em minuto. O teste cobre as duas pontas com o relógio na mão.
import test from 'node:test';
import assert from 'node:assert/strict';
import {bancoDeMentira} from './banco-de-mentira.mjs';
import {definir} from './stub-workers.mjs';

const banco = bancoDeMentira();
definir('DB', banco.binding);
definir('RESEND_API_KEY', 're_de_mentira');

const email = await import('../lib/email');
const lembretes = await import('../lib/lembretes');

const daquiA = (minutos: number) => new Date(Date.now() + minutos * 60_000).toISOString();

const call = (id: string, minutos: number) => ({
  meetingId: id, start: daquiA(minutos), duracao: 45,
  closerEmail: 'caio@equipe.com', closerNome: 'Closer Sênior',
  leadNome: 'Rafael Souza', sdrNome: 'Kaio',
  leadTelefone: '+55 11 98888-7777', leadInstagram: '@rafa.souza',
  dealId: 'd9', link: 'https://meet.example.com/xyz',
});

function dubleQue(...respostas: ({ok: true} | {ok: false; motivo: string})[]) {
  let i = 0;
  const chamadas: string[] = [];
  email.usarEntregador(async (m) => {chamadas.push(m.chave); return respostas[Math.min(i++, respostas.length - 1)];});
  return chamadas;
}

test('a call de daqui a 20 minutos recebe o aviso', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  await lembretes.guardarLembrete(call('m1', 20));
  const r = await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(r.devidos, 1);
  assert.equal(r.mandados, 1);
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0], /^lembrete:m1:/);
});

test('a call de daqui a duas horas ainda não recebe', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  await lembretes.guardarLembrete(call('m2', 120));
  const r = await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(r.devidos, 0);
  assert.equal(chamadas.length, 0);
});

test('a call que já começou não recebe aviso atrasado', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  await lembretes.guardarLembrete(call('m3', -5));
  const r = await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(r.devidos, 0);
  assert.equal(chamadas.length, 0);
});

test('o cron rodando doze vezes manda UM aviso só', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  await lembretes.guardarLembrete(call('m4', 25));
  for (let i = 0; i < 12; i += 1) await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(chamadas.length, 1, 'uma entrega, doze rodadas');
  assert.equal(banco.emails.length, 1);
});

test('remarcar para outra hora dá direito a um aviso novo', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  await lembretes.guardarLembrete(call('m5', 25));
  await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(chamadas.length, 1);

  // Remarcada para daqui a 10 minutos: é outra call, no que importa aqui.
  await lembretes.guardarLembrete(call('m5', 10));
  await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(chamadas.length, 2);
  assert.notEqual(chamadas[0], chamadas[1], 'a chave mudou junto com a hora');
});

test('salvar de novo a MESMA hora não reabre o aviso', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  const c = call('m6', 25);
  await lembretes.guardarLembrete(c);
  await lembretes.mandarLembretes('nexo.exemplo');
  // Trocar o closer sem mexer no horário passa por aqui de novo.
  await lembretes.guardarLembrete({...c, closerNome: 'Acácio', closerEmail: 'acacio@equipe.com'});
  await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(chamadas.length, 1);
});

test('cancelar a call apaga o bilhete', async () => {
  banco.limpar();
  const chamadas = dubleQue({ok: true});
  await lembretes.guardarLembrete(call('m7', 25));
  await lembretes.esquecerLembrete('m7');
  const r = await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(r.devidos, 0);
  assert.equal(chamadas.length, 0);
  assert.equal(banco.lembretes.length, 0);
});

test('aviso que o Resend recusou não é tentado de novo pela varredura', async () => {
  banco.limpar();
  dubleQue({ok: false, motivo: 'Resend 403'});
  await lembretes.guardarLembrete(call('m8', 25));
  await lembretes.mandarLembretes('nexo.exemplo');
  const r = await lembretes.mandarLembretes('nexo.exemplo');
  assert.equal(r.devidos, 0, 'quem reenvia é a fila de e-mail, não a varredura');
  assert.equal(banco.emails.length, 1);
  assert.equal(banco.emails[0].estado, 'pendente');
});

test('o corpo diz o lead, a hora e quem marcou', () => {
  const c = call('m9', 30);
  const corpo = lembretes.corpoDoLembrete(c, 'nexo.exemplo');
  assert.match(corpo.assunto, /Call em 30 minutos: Rafael Souza/);
  assert.match(corpo.html, /Rafael Souza/);
  assert.match(corpo.html, /45 minutos/);
  assert.match(corpo.html, /Marcada por/);
  assert.match(corpo.html, /Kaio/);
  // O closer tem o atalho na mão: em meia hora o que ele vai fazer é chamar o lead.
  assert.match(corpo.html, /wa\.me\/5511988887777/);
  assert.match(corpo.html, /instagram\.com\/rafa\.souza/);
  assert.match(corpo.html, /\?lead=d9/);
  assert.match(corpo.texto, /nexo\.exemplo/);
  // A regra da interface vale no e-mail: nada de emoji.
  assert.ok(!/\p{Extended_Pictographic}/u.test(corpo.html), 'sem emoji');
});
