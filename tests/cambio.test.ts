import test from 'node:test';
import assert from 'node:assert/strict';
import {converterParaReal} from '../lib/integracoes/cambio';

// Sem binding DB no teste, o cache em `integration_cache` falha e é engolido
// pelo try/catch — o que exercita exatamente o caminho "só rede".
//
// A memória do módulo, porém, sobrevive entre testes do mesmo arquivo: cada
// teste usa um dia diferente para não ler a cotação que o anterior guardou.

type Resposta = {cotacaoCompra: number} | null;
function fingirPtax(porDia: Record<string, Resposta>) {
 const chamados: string[] = [];
 globalThis.fetch = (async (url: string | URL) => {
  const texto = String(url);
  const dia = /dataCotacao='(\d{2})-(\d{2})-(\d{4})'/.exec(texto)!;
  const iso = `${dia[3]}-${dia[1]}-${dia[2]}`;
  chamados.push(iso);
  const r = porDia[iso];
  return {ok: true, json: async () => ({value: r ? [r] : []})} as Response;
 }) as typeof fetch;
 return chamados;
}

const vendaDolar = (quando: string, grossCents: number) => ({
 grossCents, discountCents: 0, feeCents: 5450, partnerCents: 51188, netCents: 51187,
 currency: 'USD', paidAt: quando, createdAt: quando,
});

test('venda em real não consulta cotação nenhuma', async () => {
 const chamados = fingirPtax({});
 const v = await converterParaReal({
  grossCents: 39790, discountCents: 0, feeCents: 99, partnerCents: 0, netCents: 39691,
  currency: 'BRL', paidAt: '2026-11-04T15:06:52-03:00', createdAt: '2026-11-04T15:06:34-03:00',
 });
 assert.equal(chamados.length, 0, 'real é 99,6% da base: não pode pagar chamada de rede');
 assert.equal(v.grossCents, 39790);
 assert.equal(v.currency, 'BRL');
 assert.equal(v.originalCurrency, null, 'venda em real não tem moeda de origem para mostrar');
 assert.equal(v.fxRate, null);
});

test('dólar vira real pela PTAX do dia da venda', async () => {
 fingirPtax({'2026-11-12': {cotacaoCompra: 5.6137}});
 const v = await converterParaReal(vendaDolar('2026-11-12T07:44:12.746Z', 107924));
 // US$ 1.079,24 x 5,6137 = R$ 6.058,53 — a Mentoria que entrava como mil reais.
 assert.equal(v.grossCents, 605853);
 assert.equal(v.netCents, Math.round(51187 * 5.6137));
 assert.equal(v.currency, 'BRL', 'as colunas de dinheiro são sempre reais');
 assert.equal(v.originalCurrency, 'USD');
 assert.equal(v.originalGrossCents, 107924, 'o que o cliente pagou continua guardado');
 assert.equal(v.fxRate, 5.6137);
 assert.equal(v.fxDate, '2026-11-12');
});

test('venda no sábado usa a cotação do último dia útil', async () => {
 // 14/11/2026 é sábado e 15 é domingo: a PTAX de sexta é a que vale.
 const chamados = fingirPtax({'2026-11-13': {cotacaoCompra: 5.7}, '2026-11-14': null, '2026-11-15': null});
 const v = await converterParaReal(vendaDolar('2026-11-15T18:00:00.000Z', 10000));
 assert.deepEqual(chamados, ['2026-11-15', '2026-11-14', '2026-11-13'], 'anda para trás um dia por vez');
 assert.equal(v.grossCents, 57000);
 assert.equal(v.fxDate, '2026-11-13', 'a tela tem de poder dizer de que dia é a cotação');
});

test('Banco Central fora do ar não transforma dólar em real', async () => {
 globalThis.fetch = (async () => { throw new Error('rede fora'); }) as typeof fetch;
 const v = await converterParaReal(vendaDolar('2026-10-07T12:00:00.000Z', 107924));
 // Sem cotação, o valor fica como veio e a moeda continua declarada: a venda
 // aparece visivelmente em dólar, em vez de virar R$ 1.079,24 no faturamento.
 assert.equal(v.grossCents, 107924);
 assert.equal(v.currency, 'USD');
 assert.equal(v.fxRate, null);
});

test('moeda sem fonte oficial ligada não recebe cotação inventada', async () => {
 const chamados = fingirPtax({'2026-11-12': {cotacaoCompra: 5.6137}});
 const v = await converterParaReal({...vendaDolar('2026-11-12T07:44:12.746Z', 100000), currency: 'EUR'});
 assert.equal(chamados.length, 0, 'a PTAX ligada aqui é a do dólar');
 assert.equal(v.currency, 'EUR');
 assert.equal(v.grossCents, 100000);
});
