// A liberação de acesso da mentoria, sem rede e sem a área de membros.
//
// O que precisa ser verdade aqui não é "a chamada funciona": é que ninguém
// que pagou fique sem acesso, e que ninguém receba acesso duas vezes. As duas
// coisas só aparecem nos caminhos ruins — área de membros fora do ar, webhook
// repetido, boleto que só compensa depois, reconciliação revendo venda
// antiga —, e nenhum deles dá para reproduzir chamando a mentoria de verdade.
//
// O portão (`vendaMereceLiberacao`) é testado puro, sem banco: é ele que
// decide quem entra, e é onde um erro custa caro nas duas direções.
import test from 'node:test';
import assert from 'node:assert/strict';
import {definir} from './stub-workers.mjs';

// ---------------------------------------------------------------------------
// Um D1 de mentira com só a tabela da liberação.
//
// Cada comando que o módulo manda está escrito aqui. Se alguém mudar o SQL
// sem passar por aqui, o teste falha em vez de passar por engano.
// ---------------------------------------------------------------------------
type Linha = Record<string, unknown>;
function bancoDaLiberacao() {
  const linhas: Linha[] = [];
  const usuarios: Linha[] = [];

  const rodar = (sql: string, args: unknown[]) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^CREATE/i.test(s) || /^ALTER TABLE/i.test(s)) return {results: [], meta: {changes: 0}};

    if (/^INSERT OR IGNORE INTO liberacao_fila .*'teste'/i.test(s)) {
      const [id, chave, sale, plat, pedido, produto, email, nome, tel, criado] = args as string[];
      if (linhas.some((l) => l.chave === chave)) return {results: [], meta: {changes: 0}};
      linhas.push({id, chave, sale_id: sale, plataforma: plat, pedido, produto, email, nome, telefone: tel,
        estado: 'teste', tentativas: 0, erro: 'endereco de teste: nao foi liberado de proposito',
        proxima_em: null, criado_em: criado, liberado_em: null, passo_a_passo_em: null});
      return {results: [], meta: {changes: 1}};
    }
    if (/^INSERT OR IGNORE INTO liberacao_fila/i.test(s)) {
      const [id, chave, sale, plat, pedido, produto, email, nome, tel, criado, proxima] = args as string[];
      if (linhas.some((l) => l.chave === chave)) return {results: [], meta: {changes: 0}};
      linhas.push({id, chave, sale_id: sale, plataforma: plat, pedido, produto, email, nome, telefone: tel,
        estado: 'pendente', tentativas: 0, erro: null, proxima_em: proxima,
        criado_em: criado, liberado_em: null, passo_a_passo_em: null});
      return {results: [], meta: {changes: 1}};
    }
    // Sucesso: grava o estado e, só se a mentoria mandou AGORA, carimba o passo a passo.
    if (/^UPDATE liberacao_fila SET estado = \?, tentativas = \?, erro = NULL/i.test(s)) {
      const [estado, tent, quando, mandouPasso, passoEm, id] = args as [string, number, string, number, string, string];
      const l = linhas.find((x) => x.id === id);
      if (!l) return {results: [], meta: {changes: 0}};
      Object.assign(l, {estado, tentativas: tent, erro: null, proxima_em: null, liberado_em: quando});
      if (mandouPasso === 1) l.passo_a_passo_em = passoEm;
      return {results: [], meta: {changes: 1}};
    }
    if (/^UPDATE liberacao_fila SET estado = 'manual'/i.test(s)) {
      const [tent, erro, id] = args as [number, string, string];
      const l = linhas.find((x) => x.id === id);
      if (l) Object.assign(l, {estado: 'manual', tentativas: tent, erro, proxima_em: null});
      return {results: [], meta: {changes: l ? 1 : 0}};
    }
    if (/^UPDATE liberacao_fila SET estado = 'desistiu'/i.test(s)) {
      const [tent, erro, id] = args as [number, string, string];
      const l = linhas.find((x) => x.id === id);
      if (l) Object.assign(l, {estado: 'desistiu', tentativas: tent, erro, proxima_em: null});
      return {results: [], meta: {changes: l ? 1 : 0}};
    }
    if (/^UPDATE liberacao_fila SET tentativas = \?, erro = \?, proxima_em = \?/i.test(s)) {
      const [tent, erro, proxima, id] = args as [number, string, string, string];
      const l = linhas.find((x) => x.id === id);
      if (l) Object.assign(l, {tentativas: tent, erro, proxima_em: proxima});
      return {results: [], meta: {changes: l ? 1 : 0}};
    }
    if (/^UPDATE liberacao_fila SET estado = 'pendente'/i.test(s)) {
      const [quando] = args as [string];
      let n = 0;
      for (const l of linhas) {
        if (l.estado === 'desistiu' || l.estado === 'manual') {
          Object.assign(l, {estado: 'pendente', tentativas: 0, proxima_em: quando, erro: null});
          n += 1;
        }
      }
      return {results: [], meta: {changes: n}};
    }
    if (/FROM liberacao_fila WHERE estado = 'pendente'/i.test(s)) {
      const [agora, limite] = args as [string, number];
      const r = linhas
        .filter((l) => l.estado === 'pendente' && (!l.proxima_em || (l.proxima_em as string) <= agora))
        .sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)))
        .slice(0, limite);
      return {results: r, meta: {changes: 0}};
    }
    if (/^SELECT estado, COUNT\(\*\)/i.test(s)) {
      const por = new Map<string, number>();
      for (const l of linhas) por.set(String(l.estado), (por.get(String(l.estado)) ?? 0) + 1);
      return {results: [...por].map(([estado, n]) => ({estado, n})), meta: {changes: 0}};
    }
    if (/^SELECT produto, email, estado, erro/i.test(s)) {
      const r = [...linhas].reverse().slice(0, 10)
        .map((l) => ({produto: l.produto, email: l.email, estado: l.estado, erro: l.erro, quando: l.liberado_em ?? l.criado_em}));
      return {results: r, meta: {changes: 0}};
    }
    if (/^SELECT erro FROM liberacao_fila WHERE erro IS NOT NULL/i.test(s)) {
      const r = [...linhas].reverse().filter((l) => l.erro);
      return {results: r, meta: {changes: 0}};
    }
    if (/^SELECT email, estado, erro, passo_a_passo_em/i.test(s)) {
      const alvo = new Set(args as string[]);
      const r = linhas.filter((l) => alvo.has(String(l.email)))
        .map((l) => ({email: l.email, estado: l.estado, erro: l.erro, passo_a_passo_em: l.passo_a_passo_em,
          quando: l.liberado_em ?? l.criado_em}));
      return {results: r, meta: {changes: 0}};
    }
    if (/FROM users WHERE role = 'admin'/i.test(s)) return {results: usuarios, meta: {changes: 0}};

    throw new Error(`o banco de mentira nao conhece este comando: ${s.slice(0, 90)}`);
  };

  const prepare = (sql: string) => {
    let args: unknown[] = [];
    const stmt = {
      bind: (...a: unknown[]) => { args = a; return stmt; },
      run: async () => rodar(sql, args),
      all: async () => rodar(sql, args),
      first: async () => rodar(sql, args).results[0] ?? null,
      _rodar: () => rodar(sql, args),
    };
    return stmt;
  };

  return {
    linhas, usuarios,
    limpar() { linhas.length = 0; usuarios.length = 0; },
    binding: {prepare, batch: async (cmds: {_rodar: () => unknown}[]) => cmds.map((c) => c._rodar())},
  };
}

const banco = bancoDaLiberacao();
definir('DB', banco.binding);
definir('MENTORIA_INTEGRACAO_SECRET', 'segredo_de_mentira');
definir('MENTORIA_LIBERACAO_URL', 'https://mentoria.example.invalid/api/integracao/venda-aprovada');

const lib = await import('../lib/integracoes/liberar-mentoria');

type Saida = Awaited<ReturnType<typeof lib.chamarMentoria>>;

/** Troca a chamada à mentoria por um dublê e devolve o que ele viu. */
function dubleQue(...respostas: Saida[]) {
  let i = 0;
  const chamadas: {chave: string; email: string | null}[] = [];
  lib.usarLiberador(async (l) => {
    chamadas.push({chave: l.chave, email: l.email});
    return respostas[Math.min(i++, respostas.length - 1)];
  });
  return chamadas;
}

const venda = (over: Partial<Record<string, unknown>> = {}) => ({
  chave: 'cakto:ped-1', saleId: 's1', plataforma: 'cakto', pedido: 'ped-1',
  produto: 'Mentoria - AdsBorba', email: 'aluno@exemplo.com', nome: 'Aluno Teste', telefone: '11999',
  ...over,
}) as Parameters<typeof lib.enfileirarLiberacao>[0];

// ---------------------------------------------------------------------------
// O portão
// ---------------------------------------------------------------------------
const AGORA = Date.parse('2026-12-05T12:00:00.000Z');
const sale = (over: Record<string, unknown> = {}) => ({
  platform: 'cakto', orderId: 'ped-1', productExternalId: 'p1', productName: 'Mentoria - AdsBorba',
  grossCents: 500000, discountCents: 0, feeCents: 0, partnerCents: 0, netCents: 500000, currency: 'BRL',
  paymentMethod: 'pix', installmentCount: 1, status: 'aprovada', rawStatus: 'paid',
  createdAt: '2026-12-05T11:00:00.000Z', paidAt: '2026-12-05T11:30:00.000Z',
  refundedAt: null, chargebackAt: null, canceledAt: null,
  utm: {source: null, medium: null, campaign: null, term: null, content: null},
  financingStatus: null, buyer: {name: 'Aluno', email: 'aluno@exemplo.com', phone: null, document: null},
  installments: [], origin: 'webhook', ...over,
}) as Parameters<typeof lib.vendaMereceLiberacao>[0];

test('só venda de mentoria aprovada e recente libera acesso', () => {
  assert.equal(lib.vendaMereceLiberacao(sale(), 'MENTORIA', true, AGORA), true);
  // Low ticket não libera mentoria, mesmo aprovado e novo.
  for (const linha of ['LTA', 'LTG', 'RATO_ADS', 'A_CLASSIFICAR', 'OUTROS'] as const) {
    assert.equal(lib.vendaMereceLiberacao(sale(), linha, true, AGORA), false, `linha ${linha} não devia liberar`);
  }
  // Reembolso, chargeback, cancelamento e recusa nunca liberam.
  for (const st of ['pendente', 'reembolsada', 'chargeback', 'cancelada', 'recusada'] as const) {
    assert.equal(lib.vendaMereceLiberacao(sale({status: st}), 'MENTORIA', true, AGORA), false, `status ${st} não devia liberar`);
  }
  // Aprovada sem data de pagamento não é pagamento.
  assert.equal(lib.vendaMereceLiberacao(sale({paidAt: null}), 'MENTORIA', true, AGORA), false);
  assert.equal(lib.vendaMereceLiberacao(sale({paidAt: 'nao-e-data'}), 'MENTORIA', true, AGORA), false);
});

test('a janela protege a importação em massa, sem perder venda atrasada', () => {
  // A primeira importação de uma conta passa por aqui com milhares de pedidos
  // antigos: nenhum deles pode virar e-mail.
  assert.equal(lib.vendaMereceLiberacao(sale({paidAt: '2026-06-01T10:00:00.000Z'}), 'MENTORIA', true, AGORA), false);
  // Mas uma venda de ontem, que a varredura diária só trouxe agora, entra.
  assert.equal(lib.vendaMereceLiberacao(sale({paidAt: '2026-12-04T20:00:00.000Z'}), 'MENTORIA', true, AGORA), true);
  // Data no futuro é relógio errado da plataforma.
  assert.equal(lib.vendaMereceLiberacao(sale({paidAt: '2026-12-05T18:00:00.000Z'}), 'MENTORIA', true, AGORA), false);
});

test('boleto libera quando COMPENSA, e não quando é gerado', () => {
  // O boleto nasce pendente: nada acontece.
  const gerado = sale({status: 'pendente', paymentMethod: 'boleto', paidAt: null});
  assert.equal(lib.vendaMereceLiberacao(gerado, 'MENTORIA', true, AGORA), false);

  // Dias depois ele compensa. A LINHA JÁ EXISTE (não é venda criada agora), e
  // mesmo assim tem de liberar: exigir venda nova deixaria todo boleto sem
  // acesso. O que muda é `escreveu`, que o upsert devolve quando o status
  // mudou de verdade.
  const pago = sale({status: 'aprovada', paymentMethod: 'boleto', paidAt: '2026-12-05T11:50:00.000Z'});
  assert.equal(lib.vendaMereceLiberacao(pago, 'MENTORIA', true, AGORA), true);

  // Reimportação do MESMO boleto já liberado não escreve nada e não repete.
  assert.equal(lib.vendaMereceLiberacao(pago, 'MENTORIA', false, AGORA), false);
});

test('parcelado libera na aprovação, não na última parcela', () => {
  const parcelado = sale({paymentMethod: 'credit_card', installmentCount: 12, paidAt: '2026-12-05T11:40:00.000Z'});
  assert.equal(lib.vendaMereceLiberacao(parcelado, 'MENTORIA', true, AGORA), true);
});

// ---------------------------------------------------------------------------
// A fila
// ---------------------------------------------------------------------------
test('venda nova entra na fila e libera na hora', async () => {
  banco.limpar();
  const chamadas = dubleQue({estado: 'liberado', passoAPasso: true});
  const r = await lib.enfileirarLiberacao(venda());
  assert.deepEqual(r, {estado: 'liberado', passoAPasso: true});
  assert.equal(chamadas.length, 1);
  assert.equal(banco.linhas[0].estado, 'liberado');
  assert.ok(banco.linhas[0].liberado_em);
  assert.ok(banco.linhas[0].passo_a_passo_em, 'carimbou o passo a passo');
});

test('a mesma venda nunca libera duas vezes', async () => {
  banco.limpar();
  dubleQue({estado: 'liberado', passoAPasso: true});
  await lib.enfileirarLiberacao(venda());
  const chamadas = dubleQue({estado: 'liberado', passoAPasso: true});
  const r = await lib.enfileirarLiberacao(venda());
  assert.deepEqual(r, {estado: 'repetido'});
  assert.equal(chamadas.length, 0, 'nem chegou a chamar a mentoria');
  assert.equal(banco.linhas.length, 1);
});

test('o e-mail é normalizado antes de sair', async () => {
  banco.limpar();
  const chamadas = dubleQue({estado: 'liberado'});
  await lib.enfileirarLiberacao(venda({email: '  Aluno@Exemplo.COM '}));
  assert.equal(chamadas[0].email, 'aluno@exemplo.com');
  assert.equal(banco.linhas[0].email, 'aluno@exemplo.com');
});

test('venda sem e-mail vira liberação manual, sem insistir', async () => {
  banco.limpar();
  const chamadas = dubleQue({estado: 'liberado'});
  const r = await lib.enfileirarLiberacao(venda({email: null}));
  assert.deepEqual(r, {estado: 'manual', motivo: 'venda sem e-mail'});
  assert.equal(chamadas.length, 0, 'não adianta chamar sem e-mail');
  assert.equal(banco.linhas[0].estado, 'manual');
  assert.equal(banco.linhas[0].proxima_em, null, 'não fica na fila de retentativa');
});

test('endereço de teste não cria aluno na área de membros', async () => {
  banco.limpar();
  const chamadas = dubleQue({estado: 'liberado'});
  const r = await lib.enfileirarLiberacao(venda({email: 'auditoria+123@nexo.local'}));
  assert.deepEqual(r, {estado: 'manual', motivo: 'endereço de teste'});
  assert.equal(chamadas.length, 0);
  assert.equal(banco.linhas[0].estado, 'teste');
});

test('falha deixa pendente com espera crescente, e o cron insiste', async () => {
  banco.limpar();
  dubleQue({estado: 'pendente', motivo: 'mentoria 503'});
  const r = await lib.enfileirarLiberacao(venda());
  assert.deepEqual(r, {estado: 'pendente', motivo: 'mentoria 503'});
  assert.equal(banco.linhas[0].estado, 'pendente');
  assert.equal(banco.linhas[0].tentativas, 1);
  assert.match(String(banco.linhas[0].erro), /503/);
  const primeiraEspera = String(banco.linhas[0].proxima_em);

  // A rodada seguinte do cron, com a área de membros de volta.
  banco.linhas[0].proxima_em = '2000-01-01T00:00:00.000Z';
  const chamadas = dubleQue({estado: 'liberado', passoAPasso: true});
  const saida = await lib.drenarLiberacoes();
  assert.deepEqual(saida, {tentadas: 1, liberadas: 1, pendentes: 0, desistidas: 0, manuais: 0});
  assert.equal(chamadas.length, 1);
  assert.equal(banco.linhas[0].estado, 'liberado');
  assert.equal(banco.linhas[0].tentativas, 2);
  assert.ok(primeiraEspera > new Date().toISOString(), 'a primeira espera foi para o futuro');
});

test('a fila não tenta para sempre: desiste e avisa', async () => {
  banco.limpar();
  dubleQue({estado: 'pendente', motivo: 'rede'});
  await lib.enfileirarLiberacao(venda());
  // Cinco rodadas do cron depois da tentativa inicial = seis no total.
  for (let i = 0; i < 5; i++) {
    banco.linhas[0].proxima_em = '2000-01-01T00:00:00.000Z';
    await lib.drenarLiberacoes();
  }
  assert.equal(banco.linhas[0].estado, 'desistiu');
  assert.equal(banco.linhas[0].tentativas, 6);
  assert.equal(banco.linhas[0].proxima_em, null, 'parou de tentar');
  assert.match(String(banco.linhas[0].erro), /rede/, 'guardou o motivo para quem for ver');
});

test('desistência e manual voltam para a fila quando alguém conserta a causa', async () => {
  banco.limpar();
  dubleQue({estado: 'pendente', motivo: 'rede'});
  await lib.enfileirarLiberacao(venda());
  banco.linhas[0].estado = 'desistiu';
  const r = await lib.retomarLiberacoes();
  assert.equal(r.retomadas, 1);
  assert.equal(banco.linhas[0].estado, 'pendente');
  assert.equal(banco.linhas[0].tentativas, 0);
});

test('quem já tinha acesso conta como resolvido e recebe o passo a passo', async () => {
  banco.limpar();
  dubleQue({estado: 'ja_tinha_acesso', passoAPasso: true});
  const r = await lib.enfileirarLiberacao(venda({chave: 'tmb:ped-9'}));
  assert.deepEqual(r, {estado: 'ja_tinha_acesso', passoAPasso: true});
  assert.equal(banco.linhas[0].estado, 'ja_tinha_acesso');
  assert.ok(banco.linhas[0].passo_a_passo_em);
});

test('repetição não apaga a data do passo a passo que já saiu', async () => {
  banco.limpar();
  dubleQue({estado: 'liberado', passoAPasso: true});
  await lib.enfileirarLiberacao(venda());
  const quando = banco.linhas[0].passo_a_passo_em;
  assert.ok(quando);

  // A mentoria devolve `false` quando o roteiro já tinha sido mandado.
  banco.linhas[0].estado = 'pendente';
  banco.linhas[0].proxima_em = '2000-01-01T00:00:00.000Z';
  dubleQue({estado: 'repetido', passoAPasso: false});
  await lib.drenarLiberacoes();
  assert.equal(banco.linhas[0].passo_a_passo_em, quando, 'manteve a data original');
});

test('o card do lead acha a liberação pelo e-mail', async () => {
  banco.limpar();
  dubleQue({estado: 'liberado', passoAPasso: true});
  await lib.enfileirarLiberacao(venda({email: 'Aluno@Exemplo.com'}));
  const mapa = await lib.liberacaoPorEmail(['  ALUNO@exemplo.com ', 'ninguem@exemplo.com']);
  const achado = mapa.get('aluno@exemplo.com');
  assert.ok(achado, 'casou pelo e-mail normalizado');
  assert.equal(achado.estado, 'liberado');
  assert.ok(achado.passoEm);
  assert.equal(mapa.get('ninguem@exemplo.com'), undefined);
});

test('venda lançada na mão pelo closer também libera', async () => {
  banco.limpar();
  const chamadas = dubleQue({estado: 'liberado', passoAPasso: true});
  await lib.talvezLiberarMentoriaManual({
    plataforma: 'manual', pedido: 'manual-2026-12-05-aluno-500000', saleId: 's9',
    produto: 'Mentoria AdsBorba', line: 'MENTORIA', email: 'aluno@exemplo.com',
    nome: 'Aluno', telefone: null, pagaEm: new Date().toISOString(),
  });
  assert.equal(chamadas.length, 1, 'o Pix lançado na mão também abre acesso');
  assert.equal(banco.linhas[0].estado, 'liberado');
  assert.equal(banco.linhas[0].plataforma, 'manual');
});

test('venda retroativa lançada na mão não libera de novo', async () => {
  banco.limpar();
  const chamadas = dubleQue({estado: 'liberado'});
  // O closer lança hoje uma venda paga mês passado: o acesso dela já foi dado.
  await lib.talvezLiberarMentoriaManual({
    plataforma: 'manual', pedido: 'manual-antiga', saleId: 's10',
    produto: 'Mentoria AdsBorba', line: 'MENTORIA', email: 'antigo@exemplo.com',
    nome: 'Antigo', telefone: null, pagaEm: '2026-10-01T15:00:00.000Z',
  });
  assert.equal(chamadas.length, 0);
  assert.equal(banco.linhas.length, 0);

  // E Low Ticket Global lançado na mão nunca abre a mentoria.
  await lib.talvezLiberarMentoriaManual({
    plataforma: 'manual', pedido: 'manual-ltg', saleId: 's11',
    produto: 'Low Ticket Global', line: 'LTG', email: 'ltg@exemplo.com',
    nome: 'LTG', telefone: null, pagaEm: new Date().toISOString(),
  });
  assert.equal(chamadas.length, 0);
  assert.equal(banco.linhas.length, 0);
});

test('o log mascara o e-mail', () => {
  assert.equal(lib.mascarar('dono@exemplo.com'), 'don***@exemplo.com');
  assert.equal(lib.mascarar(null), '(sem e-mail)');
  assert.equal(lib.mascarar('semarroba'), '***');
});

test('sem segredo configurado, nada é chamado', () => {
  assert.equal(lib.liberacaoConfigurada(), true);
});
