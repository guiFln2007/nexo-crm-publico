// A folha da equipe, e a prova de que salário e Pix não vazam.
//
// Esta é a tela mais sensível do CRM. O que este arquivo cobra, na ordem do
// que custa mais caro errar:
//
//   1. o documento que o navegador recebe NÃO TEM a folha quando quem pede
//      não administra — nem vazia, nem com os campos em branco: ela não existe
//      no objeto. Esconder a aba no menu não bastaria, porque `/api/crm` manda
//      o documento inteiro e as ferramentas do navegador leem tudo;
//   2. a tela e a rota são `soAdmin`, e isso vale para o Gestor também;
//   3. o valor do mês é salário + a comissão de `lib/comissao.ts`, sem
//      recalcular divisão de venda aqui;
//   4. o dia 31 em fevereiro paga no último dia, e não em março;
//   5. o lembrete nasce desligado e tem uma chave por pessoa, mês e gatilho.
import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState, visibleState, type Actor, type Member, type State} from '../lib/crm';
import {podeVerTela, TELAS} from '../lib/telas';
import {
  chaveDoLembrete, destinatariosDoLembrete, diaDoPagamento, folhaVazia, lembretesDoDia,
  mesDe, montarFolha, podeVerFolha, proximosPagamentos, resumoDaFolha, type Folha, type PessoaDaFolha,
} from '../lib/pagamentos';
import {corpoDoLembrete} from '../lib/folha-aviso';
import {garantirFolha, upgradeState} from '../lib/operations';

const ator = (extra: Partial<Actor> = {}): Actor => ({
  isOwner: false, projects: ['Meu projeto'], id: 'x', name: 'Alguém', role: 'Closer',
  allLeads: false, finance: false, export: false, ...extra,
});

const pessoa = (over: Partial<PessoaDaFolha> = {}): PessoaDaFolha => ({
  id: 'p1', nome: 'Editor de video', funcao: 'Editor', salarioCents: 150000,
  diaPagamento: 5, pix: 'editor@pix.test', observacao: '', ativo: true,
  criadoEm: '2026-12-01T00:00:00.000Z', ...over,
});

const comFolha = (folha: Partial<Folha> = {}): State => {
  const s = emptyState({userId: 'dono', displayName: 'Gui', email: 'gui@x.test'});
  s.folha = {...folhaVazia(), ...folha};
  return s;
};

// ===========================================================================
// 1. O dado não sai para quem não administra
// ===========================================================================

test('a folha é APAGADA do documento de quem não administra', () => {
  const s = comFolha({pessoas: [pessoa()]});
  for (const papel of ['Closer', 'SDR', 'Gestor', 'Suporte/CS', 'Editor'] as const) {
    const visto = visibleState(s, ator({role: papel}));
    assert.equal(visto.folha, undefined, `${papel} nao pode receber a folha`);
    assert.ok(!('folha' in visto), `${papel}: o campo tem de SUMIR, e nao vir vazio`);
    // A prova que importa: o Pix não está em lugar nenhum do que foi enviado.
    assert.ok(!JSON.stringify(visto).includes('editor@pix.test'), `${papel} recebeu a chave Pix`);
    assert.ok(!JSON.stringify(visto).includes('150000'), `${papel} recebeu o salario`);
  }
});

test('o dono e o Administrador recebem a folha', () => {
  const s = comFolha({pessoas: [pessoa()]});
  for (const a of [ator({isOwner: true}), ator({role: 'Administrador'})]) {
    const visto = visibleState(s, a);
    assert.equal(visto.folha?.pessoas.length, 1);
    assert.equal(visto.folha?.pessoas[0].pix, 'editor@pix.test');
  }
});

test('a TELA e a rota sao soAdmin, e o Gestor nao entra', () => {
  assert.equal(TELAS.pagamentos.soAdmin, true);
  assert.ok(podeVerTela('pagamentos', ator({isOwner: true})));
  assert.ok(podeVerTela('pagamentos', ator({role: 'Administrador'})));
  for (const papel of ['Gestor', 'SDR', 'Closer', 'Suporte/CS', 'Editor'] as const) {
    assert.ok(!podeVerTela('pagamentos', ator({role: papel})), `${papel} nao pode abrir a aba`);
  }
});

test('podeVerFolha concorda com a tela', () => {
  assert.ok(podeVerFolha(ator({isOwner: true})));
  assert.ok(podeVerFolha(ator({role: 'Administrador'})));
  assert.ok(!podeVerFolha(ator({role: 'Gestor'})));
  assert.ok(!podeVerFolha(ator({role: 'Closer'})));
});

// ===========================================================================
// 2. O valor do mês
// ===========================================================================

test('o total e salario + comissao, e as duas partes aparecem separadas', () => {
  const folha = {...folhaVazia(), pessoas: [
    pessoa({id: 'p1', nome: 'Editor', salarioCents: 150000}),
    pessoa({id: 'p2', nome: 'Caio', funcao: 'Closer', salarioCents: 0, memberId: 'caio', diaPagamento: 10}),
  ]};
  const linhas = montarFolha({folha, mes: '2026-12', comissaoPorMembro: new Map([['caio', 1701220]])});
  const editor = linhas.find((l) => l.pessoa.id === 'p1')!;
  const caio = linhas.find((l) => l.pessoa.id === 'p2')!;
  assert.equal(editor.salarioCents, 150000);
  assert.equal(editor.comissaoCents, 0, 'quem nao tem conta no CRM nao tem comissao');
  assert.equal(editor.totalCents, 150000);
  assert.equal(caio.salarioCents, 0, 'salario zero e valido: quem vive de comissao');
  assert.equal(caio.comissaoCents, 1701220);
  assert.equal(caio.totalCents, 1701220);
});

test('pessoa desativada sai da folha do mes', () => {
  const folha = {...folhaVazia(), pessoas: [pessoa({ativo: false})]};
  assert.equal(montarFolha({folha, mes: '2026-12', comissaoPorMembro: new Map()}).length, 0);
});

test('o resumo soma o que foi PAGO pelo valor congelado, e nao pelo de hoje', () => {
  /* A comissao de um mes aberto ainda sobe. Se "ja pago" lesse o total atual,
     ele cresceria sozinho depois de a transferencia ter saido. */
  const folha: Folha = {
    ...folhaVazia(),
    pessoas: [pessoa({id: 'p1', salarioCents: 100000}), pessoa({id: 'p2', nome: 'Outro', salarioCents: 50000})],
    pagos: [{pessoaId: 'p1', mes: '2026-12', pagoEm: '2026-12-05T12:00:00.000Z', porId: 'dono', porNome: 'Gui', valorCents: 90000, salarioCents: 90000, comissaoCents: 0}],
  };
  const linhas = montarFolha({folha, mes: '2026-12', comissaoPorMembro: new Map()});
  const r = resumoDaFolha(linhas);
  assert.equal(r.pessoas, 2);
  assert.equal(r.totalCents, 150000);
  assert.equal(r.pagoCents, 90000, 'o valor da marcacao, nao os 100000 de hoje');
  assert.equal(r.aPagarCents, 60000);
  assert.equal(r.pendentes, 1);
});

// ===========================================================================
// 3. O dia do pagamento
// ===========================================================================

test('dia 31 em fevereiro paga no ultimo dia, e nao em marco', () => {
  // Sem isto o rollover do `Date` jogaria para 3 de marco: pagar depois do
  // combinado por causa de aritmetica de calendario.
  assert.equal(diaDoPagamento('2027-02', 31), '2027-02-28');
  assert.equal(diaDoPagamento('2028-02', 31), '2028-02-29', 'ano bissexto');
  assert.equal(diaDoPagamento('2026-04', 31), '2026-04-30');
  assert.equal(diaDoPagamento('2026-12', 31), '2026-12-31');
  assert.equal(diaDoPagamento('2026-12', 5), '2026-12-05');
});

test('dia fora da faixa e trazido para dentro', () => {
  assert.equal(diaDoPagamento('2026-12', 0), '2026-12-01');
  assert.equal(diaDoPagamento('2026-12', 99), '2026-12-31');
});

test('os proximos pagamentos sao os que ainda nao foram pagos, do mais perto', () => {
  const folha = {...folhaVazia(), pessoas: [
    pessoa({id: 'p1', nome: 'A', diaPagamento: 20}),
    pessoa({id: 'p2', nome: 'B', diaPagamento: 10}),
    pessoa({id: 'p3', nome: 'C', diaPagamento: 5}),
  ]};
  const linhas = montarFolha({folha, mes: '2026-12', comissaoPorMembro: new Map()});
  const prox = proximosPagamentos(linhas, '2026-12-09');
  assert.deepEqual(prox.map((l) => l.pessoa.nome), ['B', 'A'], 'o dia 5 ja passou');
});

// ===========================================================================
// 4. O lembrete
// ===========================================================================

test('o lembrete nasce DESLIGADO', () => {
  assert.equal(folhaVazia().lembreteLigado, false);
  const s = emptyState({userId: 'd', displayName: 'G', email: 'g@x.test'});
  assert.equal(garantirFolha(s).lembreteLigado, false);
});

test('a migracao cria a folha e nao apaga quem ja estava', () => {
  const s = comFolha({pessoas: [pessoa()], lembreteLigado: true});
  const depois = upgradeState(s, s.ownerId);
  assert.equal(depois.folha?.pessoas.length, 1, 'rodar de novo nao pode zerar a folha');
  assert.equal(depois.folha?.lembreteLigado, true);
  // A versao sobe a cada migracao nova do documento; o que importa aqui e
  // que a da folha JA RODOU.
  assert.ok((depois.schemaVersion ?? 0) >= 4);
});

test('avisa no dia e dois dias antes, e so de quem nao foi pago', () => {
  const folha: Folha = {
    ...folhaVazia(),
    pessoas: [
      pessoa({id: 'hoje', nome: 'Hoje', diaPagamento: 9}),
      pessoa({id: 'dois', nome: 'Em dois dias', diaPagamento: 11}),
      pessoa({id: 'longe', nome: 'Longe', diaPagamento: 25}),
      pessoa({id: 'pago', nome: 'Ja pago', diaPagamento: 9}),
    ],
    pagos: [{pessoaId: 'pago', mes: '2026-12', pagoEm: 'x', porId: 'd', porNome: 'G', valorCents: 1, salarioCents: 1, comissaoCents: 0}],
  };
  const linhas = montarFolha({folha, mes: '2026-12', comissaoPorMembro: new Map()});
  const avisos = lembretesDoDia(linhas, '2026-12-09');
  assert.deepEqual(
    avisos.map((a) => [a.linha.pessoa.nome, a.quando]).sort(),
    [['Em dois dias', 'em2dias'], ['Hoje', 'hoje']],
    'quem ja foi pago e quem vence longe ficam de fora',
  );
});

test('a chave do lembrete e uma por pessoa, mes e gatilho', () => {
  assert.equal(chaveDoLembrete('p1', '2026-12', 'hoje'), 'folha:2026-12:p1:hoje');
  assert.notEqual(chaveDoLembrete('p1', '2026-12', 'hoje'), chaveDoLembrete('p1', '2026-12', 'em2dias'));
  assert.notEqual(chaveDoLembrete('p1', '2026-12', 'hoje'), chaveDoLembrete('p1', '2027-01', 'hoje'));
});

test('sem destinatario escolhido, o lembrete vai para os socios', () => {
  const socios = [{email: 'Gui@Exemplo.test'}, {email: 'caio@exemplo.test'}, {email: ''}];
  assert.deepEqual(destinatariosDoLembrete(folhaVazia(), socios), ['gui@exemplo.test', 'caio@exemplo.test']);
  const escolhido = {...folhaVazia(), destinatarios: ['financeiro@exemplo.test']};
  assert.deepEqual(destinatariosDoLembrete(escolhido, socios), ['financeiro@exemplo.test'], 'a aba manda');
});

test('o corpo do lembrete tem o valor e o Pix, e nao tem emoji', () => {
  const folha = {...folhaVazia(), pessoas: [pessoa({salarioCents: 150000, pix: 'chave@pix.test'})]};
  const linha = montarFolha({folha, mes: '2026-12', comissaoPorMembro: new Map()})[0];
  const {assunto, html, text} = corpoDoLembrete(linha, 'em2dias', '2026-12');
  assert.match(assunto, /Pagamento em 2 dias/);
  for (const corpo of [html, text]) {
    assert.match(corpo, /R\$\s?1\.500,00/, 'o valor esta la');
    assert.match(corpo, /chave@pix\.test/, 'e o Pix tambem');
  }
  assert.ok(!/\p{Extended_Pictographic}/u.test(assunto + text), 'sem emoji');
  assert.match(html, /só para quem administra/i, 'o corpo avisa a quem aquilo se destina');
});

test('o mes sai no fuso da operacao, e nao em UTC', () => {
  // 01/01 as 01:00 UTC ainda e 31/12 em Sao Paulo: o mes da folha seria o errado.
  assert.equal(mesDe('2027-01-01T01:00:00.000Z'), '2026-12');
});
