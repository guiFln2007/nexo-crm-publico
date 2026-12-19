// O trabalho que sai do caminho da resposta.
//
// O que precisa ser verdade: a resposta não espera, o trabalho acontece
// mesmo assim, e um erro lá dentro não vira "unhandled rejection" (no Worker
// isso derruba o isolate no meio de outra requisição).
import test from 'node:test';
import assert from 'node:assert/strict';
import { aguardarPendentes } from './stub-workers.mjs';
import { depois } from '../lib/depois';

test('devolve na hora e termina o trabalho depois', async () => {
  let terminou = false;
  const t0 = Date.now();
  const p = depois('lento', async () => {
    await new Promise((r) => setTimeout(r, 120));
    terminou = true;
  });
  // Quem chamou não esperou: a resposta já poderia ter saído.
  assert.equal(terminou, false, 'não pode bloquear quem chamou');
  assert.ok(Date.now() - t0 < 60, 'voltou rápido');

  await p;
  assert.equal(terminou, true, 'o trabalho terminou mesmo assim');
});

test('erro no trabalho não escapa', async () => {
  const p = depois('quebrado', async () => { throw new Error('a area de membros caiu'); });
  // Se escapasse, isto rejeitaria e o teste falharia.
  await p;
  assert.ok(true);
});

test('erro ao NEM começar também não escapa', async () => {
  const p = depois('nem comecou', () => { throw new Error('explodiu antes do await'); });
  await p;
  assert.ok(true);
});

test('o trabalho é registrado para o runtime estender a vida do isolate', async () => {
  let rodou = false;
  depois('registrado', async () => { rodou = true; });
  // `aguardarPendentes` é o dublê do waitUntil: se o trabalho não tivesse sido
  // registrado, ele não apareceria aqui e o Worker poderia morrer antes.
  await aguardarPendentes();
  assert.equal(rodou, true);
});
