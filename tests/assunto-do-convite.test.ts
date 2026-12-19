// Dois pedidos de senha não podem ter o MESMO assunto.
//
// O Gmail agrupa conversa por assunto e remetente. Com "Redefinir sua senha"
// fixo, o segundo pedido não chega como mensagem nova na caixa de entrada: ele
// entra COLAPSADO dentro da conversa do primeiro, que continua na posição
// antiga da lista. Quem pediu abre a conversa, clica no link de cima — o
// antigo — e cai em "Link inválido ou expirado", porque `createInvite`
// invalida o pedido anterior. O e-mail chegou, está na caixa, e a sensação é a
// de que nunca chegou.
//
// Foi o caso de 02/12: a mensagem ficou NÃO LIDA dentro da conversa de 01/12 e
// o convite dela nunca foi usado. Conferido na caixa de verdade — fila
// `enviado`, Resend `delivered`, rótulo `INBOX`.
//
// Não existe cabeçalho que peça ao Gmail "não agrupe". O assunto distinto é a
// única alavanca, e é isto que este teste cobra.
import test from 'node:test';
import assert from 'node:assert/strict';
import {definir} from './stub-workers.mjs';

definir('APP_PUBLIC_HOST', 'nexo-crm.nexoborba.workers.dev');

const {corpoDoConvite, seloDoAssunto} = await import('../lib/auth');

const LINK = 'https://nexo-crm.nexoborba.workers.dev/definir-senha?token=abc';

test('o assunto do reset carrega a hora do pedido', () => {
  // 02/12 00:12 UTC é 01/12 21:12 em São Paulo: o selo é lido por gente, e o
  // Worker roda em UTC.
  const {assunto} = corpoDoConvite(LINK, 'reset', undefined, new Date('2026-12-02T00:12:52.046Z'));
  assert.equal(assunto, 'Redefinir sua senha · 01/12 às 21:12');
});

test('o convite também, porque é reenviado pelo mesmo botão', () => {
  const {assunto} = corpoDoConvite(LINK, 'invite', 'Closer', new Date('2026-12-08T19:05:00.000Z'));
  assert.equal(assunto, 'Seu acesso ao AXO CRM · 08/12 às 16:05');
});

test('dois pedidos no mesmo dia saem com assuntos DIFERENTES', () => {
  const um = corpoDoConvite(LINK, 'reset', undefined, new Date('2026-12-01T18:34:15.902Z')).assunto;
  const dois = corpoDoConvite(LINK, 'reset', undefined, new Date('2026-12-02T00:12:52.046Z')).assunto;
  assert.notEqual(um, dois, 'assunto igual faz o Gmail agrupar e esconder o pedido novo');
});

test('o selo vira hora de São Paulo, não UTC', () => {
  assert.equal(seloDoAssunto(new Date('2026-12-08T02:30:00.000Z')), '07/12 às 23:30');
});

test('o corpo avisa que o pedido novo derruba o anterior', () => {
  const {html, text} = corpoDoConvite(LINK, 'reset', undefined, new Date('2026-12-08T19:05:00.000Z'));
  for (const corpo of [html, text]) {
    assert.match(corpo, /deixar de valer/, 'quem abre a mensagem velha tem de saber que o link dela já não serve');
    assert.match(corpo, /mais recente/);
  }
});

test('o título DENTRO do e-mail fica sem o selo', () => {
  // O selo serve para a lista da caixa de entrada. Repetido no h1 ele só
  // polui a leitura de quem já abriu a mensagem.
  const {html} = corpoDoConvite(LINK, 'reset', undefined, new Date('2026-12-08T19:05:00.000Z'));
  assert.match(html, /<h1[^>]*>Redefinir sua senha<\/h1>/);
});
