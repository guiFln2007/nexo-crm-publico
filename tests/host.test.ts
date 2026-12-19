import test from 'node:test';
import assert from 'node:assert/strict';
import {bloqueadoNaInternet,normalizarHost} from '../lib/host';

const PUB = 'nexo-crm.nexoborba.workers.dev';

test('o ponto final do FQDN é o mesmo host',()=>{
 assert.equal(normalizarHost('nexo-crm.nexoborba.workers.dev.'),PUB);
 assert.equal(normalizarHost('NEXO-CRM.Nexoborba.Workers.Dev.:443'),PUB);
 assert.equal(bloqueadoNaInternet(`${PUB}.`,'/',PUB),false,'o CRM responde com o ponto');
 assert.equal(bloqueadoNaInternet(PUB,'/',PUB),false,'e sem o ponto também');
 assert.equal(bloqueadoNaInternet(PUB,'/',`${PUB}.`),false,'ponto na variável não quebra');
});

test('host de fora continua só nos webhooks',()=>{
 assert.equal(bloqueadoNaInternet('outro.exemplo.com','/',PUB),true);
 assert.equal(bloqueadoNaInternet('outro.exemplo.com.','/api/leads',PUB),true);
 assert.equal(bloqueadoNaInternet('outro.exemplo.com','/api/webhooks/cakto',PUB),false,'webhook sempre passa');
 assert.equal(bloqueadoNaInternet(PUB,'/',undefined),true,'sem APP_PUBLIC_HOST, nada além de webhook');
});

test('a máquina local responde tudo',()=>{
 for(const h of ['127.0.0.1:5173','localhost:5173','[::1]:5173','::1'])
  assert.equal(bloqueadoNaInternet(h,'/',undefined),false,h);
});
