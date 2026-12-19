// A senha no Workers.
//
// Estes testes existem porque o CRM subiu para a Cloudflare com PBKDF2 em
// 600.000 iterações: funcionava na máquina e derrubava todo mundo publicado,
// com "iteration counts above 100000 are not supported". Ninguém conseguia
// criar senha nem entrar.
import test from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,verifyPassword,PBKDF2_TETO,passwordProblem} from '../lib/auth';

test('senha nova nasce dentro do teto da plataforma',async()=>{
 const r=await hashPassword('SenhaBoa#2026');
 assert.ok(r.iterations<=PBKDF2_TETO,`${r.iterations} passa do teto de ${PBKDF2_TETO}`);
 assert.equal(r.iterations,100_000);
 assert.ok(r.hash.length>0&&r.salt.length>0);
});

test('a senha certa entra e a errada não',async()=>{
 const {hash,salt,iterations}=await hashPassword('SenhaBoa#2026');
 assert.equal(await verifyPassword('SenhaBoa#2026',hash,salt,iterations),true);
 assert.equal(await verifyPassword('SenhaBoa#2027',hash,salt,iterations),false);
 assert.equal(await verifyPassword('',hash,salt,iterations),false);
});

test('hash antigo de 600k e avisado como incompativel, nao como senha errada',async()=>{
 const {hash,salt}=await hashPassword('SenhaBoa#2026');
 const r=await verifyPassword('SenhaBoa#2026',hash,salt,600_000);
 assert.equal(r,'incompativel','tem de dar para distinguir de senha errada, senão a pessoa tenta a senha certa até ser bloqueada');
});

test('o teto e exatamente o que o Workers aceita',async()=>{
 assert.equal(PBKDF2_TETO,100_000);
 const {hash,salt}=await hashPassword('x');
 assert.equal(await verifyPassword('x',hash,salt,PBKDF2_TETO+1),'incompativel');
});

test('senha fraca nao passa, e a mensagem e em portugues',()=>{
 for (const ruim of ['','123','abc']) {
  const p=passwordProblem(ruim);
  assert.ok(p,`"${ruim}" devia ser recusada`);
  assert.ok(!/[A-Za-z]+Error|undefined|null/.test(p),'mensagem não pode ser técnica');
 }
 assert.equal(passwordProblem('SenhaBoa#2026'),null);
});
