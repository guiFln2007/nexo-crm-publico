// O CASO REAL de 02/12: um lead que atravessou o sistema inteiro.
//
// O SDR Um (SDR) cadastrou o lead "Chupetovski", marcou a call das 22:30 com o
// Closer Sênior (closer), moveu para Call feita e fechou em WIN. Quatro linhas de
// histórico, uma call, nenhuma venda — e `value` ZERO, porque o "Como foi a
// call?" não pedia o valor.
//
// Os números vêm do retrato que foi salvo antes de o pipeline ser arquivado
// (`backups-local/retrato-card-…json`), transcritos aqui para o caso não
// depender de um arquivo que não é versionado nem de um card que já saiu da
// tela. É este o teste que cobra a conta do Desempenho sobre o caminho que a
// equipe realmente faz.
import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularDesempenho, passagens} from '../lib/desempenho';
import {emptyState, type Deal, type State} from '../lib/crm';

const SDR = '8d4680bd-0c54-47dd-bfed-e172ad8c0f31';   // SDR Um
const CLOSER = 'fcd96ed9-e02e-4bd0-aefb-245e2e685150'; // Closer Sênior
const OPERACAO = 'Mentoria AdsBorba';

/** O card como ele estava no banco, com a linha do tempo de verdade. */
function casoReal(): State {
  const s = emptyState({userId: 'dono', displayName: 'Dono', email: 'dono@exemplo.com'});
  s.projects = [OPERACAO];
  s.members = [
    {id: SDR, name: 'SDR Um', email: 'sdr1@exemplo.com', role: 'SDR', funcao: '', active: true, projects: [OPERACAO]},
    {id: CLOSER, name: 'Closer Sênior', email: 'closer.senior@exemplo.com', role: 'Administrador', funcao: 'Closer', senior: true, active: true, projects: [OPERACAO]},
  ] as unknown as State['members'];
  s.contacts = [{id: 'c1', project: OPERACAO, name: 'Chupetovski', company: '', email: '', phone: '', instagram: ''}];

  /* O histórico é empilhado do mais novo para o mais antigo (`unshift`), e é
     assim que ele está no documento. A ordem importa: `passagens` percorre de
     trás para a frente. */
  const historico = [
    {id: 'h4', at: '2026-12-03T00:08:06.469Z', actor: 'SDR Um', text: 'Call fechada: Confiança no acompanhamento.'},
    {id: 'h3', at: '2026-12-03T00:07:35.987Z', actor: 'SDR Um', text: 'Movido de Call agendada para Call feita.'},
    {id: 'h2', at: '2026-12-03T00:06:35.786Z', actor: 'SDR Um', text: 'Call agendada para 02 de dez., 22:30.'},
    {id: 'h1', at: '2026-12-02T23:55:36.006Z', actor: 'SDR Um', text: 'Oportunidade criada.'},
  ];
  s.deals = [{
    id: 'd-chupetovski', contactId: 'c1', project: OPERACAO, stage: 'won',
    source: 'Instagram', product: '', campaign: '',
    ownerId: SDR, sdrId: SDR, closerId: CLOSER,
    value: 0, tags: [], notes: '', winReason: 'Confiança no acompanhamento',
    createdAt: '2026-12-02T23:55:36.006Z', updatedAt: '2026-12-03T00:08:06.469Z',
    history: historico, attachments: [], fields: {},
  }] as unknown as Deal[];
  s.meetings = [{
    id: 'm1', createdAt: '2026-12-03T00:06:35.786Z', title: 'Call AdsBorba · Chupetovski',
    dealId: 'd-chupetovski', ownerId: CLOSER, start: '2026-12-03T01:30:00.000Z',
    duration: 60, notes: '', status: 'Agendada', link: '',
  }] as unknown as State['meetings'];
  s.divisao = {sdrPercent: 5, closerPercent: 10, rodizio: null, atualizadoEm: null, socios: [
    {id: 'guilherme', nome: 'Dono', email: 'dono@exemplo.com', percent: 50},
    {id: 'caio', nome: 'Closer Sênior', email: 'closer.senior@exemplo.com', percent: 25},
    {id: 'kaio', nome: 'SDR Sênior', email: 'sdr.senior@exemplo.com', percent: 25},
  ]} as unknown as State['divisao'];
  return s;
}

const JANELA = {de: '2026-12-01', ate: '2026-12-31', operacao: OPERACAO};

test('a linha do tempo do card vira as passagens certas', () => {
  const d = casoReal().deals[0];
  assert.deepEqual(passagens(d).map((p) => p.stage), ['scheduled', 'callDone', 'won'],
    'criar o card não é passagem; marcar a call, fazer e fechar são');
});

test('o SDR conta conversa, call marcada, call feita e WIN', () => {
  const r = calcularDesempenho(casoReal(), [], JANELA);
  const sdr = r.sdrs.find((x) => x.id === SDR);
  assert.ok(sdr, 'o SDR Um aparece na tabela de SDR mesmo com `funcao` vazia — o cargo SDR basta');
  assert.equal(sdr.conversas, 1, 'o lead cadastrado por ele');
  assert.equal(sdr.callsMarcadas, 1);
  assert.equal(sdr.callsFeitas, 1);
  assert.equal(sdr.wins, 1);
  assert.equal(sdr.losses, 0);
  assert.equal(sdr.taxaAgendamento, 100, '1 call marcada em 1 conversa');
  assert.equal(sdr.comparecimento, 100, '1 call feita em 1 marcada');
  assert.equal(sdr.conversao, 100, '1 WIN em 1 call feita');
});

test('o closer conta call recebida, feita e WIN', () => {
  const r = calcularDesempenho(casoReal(), [], JANELA);
  const closer = r.closers.find((x) => x.id === CLOSER);
  assert.ok(closer, 'o Closer Sênior aparece entre os closers');
  assert.equal(closer.callsRecebidas, 1);
  assert.equal(closer.callsFeitas, 1);
  assert.equal(closer.noShow, 0);
  assert.equal(closer.wins, 1);
  assert.equal(closer.losses, 0);
  assert.equal(closer.conversao, 100);
});

test('SEM VENDA, o WIN não vira dinheiro nenhum', () => {
  /* É o buraco que o valor no WIN fecha: a call fechou, as contagens contam, e
     o líquido e a comissão são ZERO porque ninguém lançou valor. O card tinha
     `value: 0` no banco. */
  const r = calcularDesempenho(casoReal(), [], JANELA);
  const closer = r.closers.find((x) => x.id === CLOSER);
  const sdr = r.sdrs.find((x) => x.id === SDR);
  assert.ok(closer && sdr);
  assert.equal(closer.liquidoCents, 0);
  assert.equal(closer.comissaoCents, 0);
  assert.equal(sdr.comissaoCents, 0);
});

test('com a venda amarrada ao card, o dinheiro aparece nos dois', () => {
  /* A mesma janela, agora com a venda da plataforma amarrada ao card: caixa da
     operação de R$ 4.590,00 (net + partner). O SDR leva 5%, o closer é SÊNIOR
     e por isso NÃO leva os 10% do papel — leva a parte de sênior. */
  const r = calcularDesempenho(casoReal(), [{
    saleId: 'v1', dealId: 'd-chupetovski', netCents: 300_000, operacaoCents: 459_000,
    paidAt: '2026-12-03T00:10:00.000Z',
  }], JANELA);
  const closer = r.closers.find((x) => x.id === CLOSER);
  const sdr = r.sdrs.find((x) => x.id === SDR);
  assert.ok(closer && sdr);
  assert.equal(closer.liquidoCents, 300_000, 'a coluna Líquido é a fatia do dono da venda');
  assert.equal(sdr.comissaoCents, Math.round(459_000 * 0.05), 'SDR comum: 5% do caixa');
  assert.ok(closer.comissaoCents > Math.round(459_000 * 0.10),
    'sênior leva mais que os 10% do papel, porque o papel dele não é pago a ninguém');
});

test('fora da janela, o mesmo card não conta', () => {
  const r = calcularDesempenho(casoReal(), [], {de: '2026-11-01', ate: '2026-11-30', operacao: OPERACAO});
  assert.equal(r.sdrs.find((x) => x.id === SDR)?.wins ?? 0, 0);
  assert.equal(r.closers.find((x) => x.id === CLOSER)?.wins ?? 0, 0);
});
