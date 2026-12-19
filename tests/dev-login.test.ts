// O login de um clique NÃO EXISTE em produção.
//
// Entrar sem senha é a coisa mais perigosa que este CRM pode oferecer, e o que
// justifica a existência disto é só a máquina de quem programa. Este arquivo
// é a prova de que a porta está fechada em todo cenário que não seja esse —
// inclusive no que mais assusta: alguém publicar a variável por engano.
//
// As travas são INDEPENDENTES de propósito. Cada teste aqui derruba UMA e
// confere que a porta continua fechada, porque é assim que se prova que não
// há uma única linha entre o mundo e o acesso sem senha.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMAIL_DEV, devLoginLiberado, hostLocal } from '../lib/dev-login';

const LOCAL = 'http://127.0.0.1:5174/api/auth';
const PUBLICADO = 'https://nexo-crm.nexoborba.workers.dev/api/auth';

/** O cenário da máquina: tudo ligado, host local, sem host publicado. */
const naMaquina = { devLogin: '1', appPublicHost: undefined, url: LOCAL };

test('na máquina, com a variável ligada, a porta abre', () => {
  assert.equal(devLoginLiberado(naMaquina), true);
  assert.equal(devLoginLiberado({ ...naMaquina, url: 'http://localhost:5174/api/auth' }), true);
});

test('EM PRODUÇÃO a porta está fechada — é o que este arquivo existe para provar', () => {
  // O Worker publicado, como ele é hoje: APP_PUBLIC_HOST presente, host remoto
  // e nenhuma DEV_LOGIN nos segredos.
  assert.equal(devLoginLiberado({
    devLogin: undefined,
    appPublicHost: 'nexo-crm.nexoborba.workers.dev',
    url: PUBLICADO,
  }), false);
});

test('mesmo que alguém PUBLIQUE a DEV_LOGIN por engano, a porta continua fechada', () => {
  /* Este é o cenário que mais importa. `APP_PUBLIC_HOST` é o segredo que o
     deploy obriga a existir — sem ele o Worker publicado só responde webhook
     (lib/endereco.ts) —, então ele é a trava que não depende de ninguém
     lembrar de nada na hora de publicar. */
  assert.equal(devLoginLiberado({
    devLogin: '1',
    appPublicHost: 'nexo-crm.nexoborba.workers.dev',
    url: PUBLICADO,
  }), false, 'com APP_PUBLIC_HOST presente, nada abre');
});

test('e mesmo sem APP_PUBLIC_HOST, um host remoto não abre', () => {
  // A terceira trava, sozinha: o pedido não veio da máquina.
  assert.equal(devLoginLiberado({ devLogin: '1', appPublicHost: undefined, url: PUBLICADO }), false);
  assert.equal(devLoginLiberado({ devLogin: '1', appPublicHost: '', url: 'https://crm.adsborba.com/api/auth' }), false);
});

test('sem a variável ligada, nem na máquina abre', () => {
  for (const v of [undefined, '', '0', 'true', 'sim', 'yes', '2']) {
    assert.equal(devLoginLiberado({ ...naMaquina, devLogin: v }), false, `DEV_LOGIN=${JSON.stringify(v)}`);
  }
  // Só o literal "1" liga. Nada de "qualquer coisa verdadeira".
  assert.equal(devLoginLiberado({ ...naMaquina, devLogin: '1' }), true);
});

test('host local é só o da própria máquina', () => {
  for (const u of ['http://127.0.0.1:5174/x', 'http://localhost:3000/x', 'https://localhost/x', 'http://[::1]:8787/x']) {
    assert.equal(hostLocal(u), true, u);
  }
  for (const u of [
    'https://nexo-crm.nexoborba.workers.dev/x',
    'https://crm.adsborba.com/x',
    // Os disfarces: um domínio que CONTÉM localhost não é localhost.
    'https://localhost.exemplo.com/x',
    'https://127.0.0.1.exemplo.com/x',
    'https://meu-localhost/x',
    'https://evil.com/?x=127.0.0.1',
    'https://evil.com/#localhost',
    'não é uma url',
    '',
  ]) {
    assert.equal(hostLocal(u), false, u);
  }
});

test('o e-mail do acesso de teste é fixo, e de um domínio que não existe', () => {
  // A rota não aceita escolher quem entrar, e `@nexo.local` é o domínio que o
  // CRM já trata como endereço de teste em `lib/email.ts`.
  assert.equal(EMAIL_DEV, 'dev@nexo.local');
  assert.match(EMAIL_DEV, /@nexo\.local$/);
});

test('a rota do CRM publicado responde 404 ao dev-login', { concurrency: false }, async (t) => {
  /* A prova no ALVO DE VERDADE, e não só na função pura: se este teste rodar
     com rede, ele chama o Worker publicado e cobra o 404. Sem rede ele é
     pulado — um teste que falha no avião não ajuda ninguém —, e as travas
     continuam cobertas pelos casos acima. */
  const alvo = 'https://nexo-crm.nexoborba.workers.dev/api/auth';
  let r: Response;
  try {
    r = await fetch(alvo, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://nexo-crm.nexoborba.workers.dev' },
      body: JSON.stringify({ action: 'dev-login' }),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    t.skip('sem rede para falar com o CRM publicado');
    return;
  }
  /* DOIS status provam a mesma coisa, e a diferença é só se este código já
     foi publicado:

       404  o handler existe e as travas o fecharam — é o alvo;
       400  "Ação desconhecida", a resposta do publicado que ainda NÃO conhece
            o dev-login. Também não dá acesso.

     O que não pode, em nenhum dos dois, é vir sessão. Por isso a asserção que
     importa não é o número: é a ausência de `user` e de cookie. */
  assert.ok([404, 400].includes(r.status), `esperava 404 (publicado) ou 400 (ainda não publicado), veio ${r.status}`);
  const corpo = await r.json().catch(() => ({})) as { user?: unknown };
  assert.equal(corpo.user, undefined, 'em produção o dev-login não devolve sessão nenhuma');
  assert.ok(!(r.headers.getSetCookie?.() ?? []).length, 'nem cookie');
  if (r.status === 400) {
    t.diagnostic('o CRM publicado ainda não tem este código: ele responde 400 "Ação desconhecida".');
  }
});

test('o CRM publicado não anuncia o botão na tela de login', { concurrency: false }, async (t) => {
  let r: Response;
  try {
    r = await fetch('https://nexo-crm.nexoborba.workers.dev/api/auth', { signal: AbortSignal.timeout(12_000) });
  } catch {
    t.skip('sem rede para falar com o CRM publicado');
    return;
  }
  const corpo = await r.json().catch(() => ({})) as { devLogin?: boolean };
  assert.notEqual(corpo.devLogin, true, 'sem `devLogin` na resposta, a tela não renderiza o botão');
});
