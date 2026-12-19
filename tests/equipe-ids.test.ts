// Uma pessoa, UM id.
//
// O defeito que este arquivo existe para impedir: o formulário "Adicionar
// pessoa" criava a conta com um uuid e, em seguida, chamava `member.save` sem
// id — que sorteia outro. A pessoa nascia com dois ids: um na agenda, nos
// cards e na comissão (`members[].id`, que é o `actor.id`), outro no login
// (`users.id`). Nada quebrava na hora, porque `atorDoPedido` casa as duas
// pontas PELO E-MAIL; o preço aparecia depois — e-mail trocado na ficha, ou
// qualquer consulta que junte por id, e a pessoa vira duas: uma com o
// histórico, outra com o acesso.
//
// Aconteceu com quatro: Closer Sênior, SDR Sênior, SDR Um e SDR Dois. O
// acerto do que já estava gravado é `scripts/unificar-ids.mjs`. O que está
// aqui é para não voltar.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mutateState} from '../lib/commands';
import {emptyState} from '../lib/crm';
import type {Actor, State} from '../lib/crm';

const DONO = '00000000-0000-4000-8000-000000000000';

function cenario(): {state: State; dono: Actor} {
  const state = emptyState({userId: DONO, displayName: 'Dono', email: 'dono@exemplo.invalid'});
  state.projects = state.projects.length ? state.projects : ['Mentoria AdsBorba'];
  const dono: Actor = {
    isOwner: true, projects: [...state.projects], id: DONO, name: 'Dono',
    role: 'Administrador', allLeads: true, finance: true, export: true,
  };
  return {state, dono};
}

const criar = (state: State, dono: Actor, payload: Record<string, unknown>) =>
  mutateState(state, {type: 'member.save', payload} as never, dono);

const pessoa = (nome: string, email: string, projects: string[]) =>
  ({name: nome, email, role: 'Closer', funcao: 'Closer', projects, active: true, allLeads: false, finance: false, export: false});

test('o mesmo e-mail não entra duas vezes na equipe', () => {
  const {state, dono} = cenario();
  const p = state.projects;
  const um = criar(state, dono, pessoa('Closer Sênior', 'caio@exemplo.invalid', p));
  assert.equal(um.members.filter((m) => m.email === 'caio@exemplo.invalid').length, 1);

  // Segunda pessoa, mesmo e-mail: recusado.
  assert.throws(() => criar(um, dono, pessoa('Closer Sênior (2)', 'caio@exemplo.invalid', p)),
    /Este e-mail já está na equipe/);

  /* E com outra caixa: o e-mail é normalizado antes de comparar, senão
     "Caio@Exemplo.Invalid" passaria pela trava e criaria a segunda ficha. */
  assert.throws(() => criar(um, dono, pessoa('Caio de novo', 'Caio@Exemplo.Invalid', p)),
    /Este e-mail já está na equipe/);
  assert.throws(() => criar(um, dono, pessoa('Caio de novo', '  CAIO@exemplo.invalid ', p)),
    /Este e-mail já está na equipe/);
});

test('editar a própria ficha não muda o id, e nem cria uma segunda', () => {
  const {state, dono} = cenario();
  const p = state.projects;
  const um = criar(state, dono, pessoa('Closer Sênior', 'caio@exemplo.invalid', p));
  const antes = um.members.find((m) => m.email === 'caio@exemplo.invalid')!;

  const dois = criar(um, dono, {...pessoa('Closer Sênior Consulting', 'caio@exemplo.invalid', p), id: antes.id, senior: true});
  const depois = dois.members.filter((m) => m.email === 'caio@exemplo.invalid');
  assert.equal(depois.length, 1, 'salvar a ficha criou uma segunda pessoa');
  assert.equal(depois[0].id, antes.id, 'salvar a ficha trocou o id da pessoa');
  assert.equal(depois[0].name, 'Closer Sênior Consulting');
  assert.equal(depois[0].senior, true);
});

/* O que a rota tem de fazer, na ordem. `criar` não dá para exercitar aqui (ela
   precisa de D1, de sessão e de e-mail), então o que se cobra é a FORMA do
   código — do mesmo jeito que `duracao-call.test.ts` varre `lib/` procurando
   número solto. Um teste de comportamento não pegaria esta regressão: com dois
   ids o CRM continua funcionando, e é justamente por isso que ela passou. */
test('a rota Equipe cria o cadastro ANTES da conta, e a conta nasce com o id dele', () => {
  const fonte = readFileSync('app/api/equipe/route.ts', 'utf8');
  const inicio = fonte.indexOf('if (action === "criar")');
  const fim = fonte.indexOf('if (action === "liberar-acesso")');
  assert.ok(inicio > 0 && fim > inicio, 'não achei o trecho de "criar" na rota');
  const criarBranch = fonte.slice(inicio, fim);

  const posCadastro = criarBranch.indexOf('type: "member.save"');
  const posConta = criarBranch.indexOf('criarUsuario(');
  assert.ok(posCadastro > 0, 'o trecho de "criar" não chama member.save');
  assert.ok(posConta > 0, 'o trecho de "criar" não chama criarUsuario');
  assert.ok(posCadastro < posConta,
    'a conta está sendo criada ANTES do cadastro: ela vai ganhar um id próprio e a pessoa nasce com dois');

  /* `criarUsuario(email, nome, admin)` com três argumentos sorteia o id. O
     quarto é o `idDesejado`, e ele tem de ser o id do membro que acabou de
     entrar no documento. */
  const chamada = /criarUsuario\(([^)]*)\)/.exec(criarBranch);
  assert.ok(chamada, 'não consegui ler a chamada de criarUsuario');
  const args = chamada![1].split(',').map((s) => s.trim());
  assert.equal(args.length, 4, `criarUsuario foi chamado com ${args.length} argumento(s); sem o 4º (idDesejado) a conta ganha um id novo`);
  assert.match(args[3], /\.id$/, `o 4º argumento é "${args[3]}"; tem de ser o id do cadastro`);

  // E a conferência depois: id diferente do pedido não passa calado.
  assert.ok(/!==\s*\w+\.id/.test(criarBranch),
    'a rota não confere se a conta nasceu com o id do cadastro');
  // O e-mail que já é de uma conta tem de ser recusado ANTES de criar nada:
  // `criarUsuario` cai no ON CONFLICT(email) e devolve o id da conta ANTIGA.
  assert.ok(/FROM users WHERE email/.test(criarBranch),
    'a rota não pergunta se o e-mail já é de uma conta antes de criar a pessoa');
});

test('a semente de contas não renomeia quem já existe', () => {
  const fonte = readFileSync('lib/auth.ts', 'utf8');
  const seed = /ON CONFLICT\(email\) DO UPDATE SET ([^"]*)/.exec(fonte.slice(fonte.indexOf('export async function ensureUsers')));
  assert.ok(seed, 'não achei o upsert da semente em ensureUsers');
  assert.ok(!/name\s*=/.test(seed![1]),
    'ensureUsers volta a escrever o nome: o literal do código desfaz, a cada isolate, o nome que a ficha da pessoa define');
});
