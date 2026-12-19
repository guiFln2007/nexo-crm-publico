import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize, saleId, statusDoEvento} from '../lib/integracoes/kirvano';
import {idDoEvento} from '../lib/integracoes/processar';
import {NOME_PLATAFORMA, lineForPlatform} from '../lib/integracoes/tipos';

/* Corpo no formato que a Kirvano entrega: FLAT (sem `data`), evento em
   `event`, dinheiro em TEXTO e os itens numa lista, com o order bump como
   item a mais e marcado em `is_order_bump`. */
const vendaComBump = {
  event: 'SALE_APPROVED',
  event_description: 'Venda aprovada',
  sale_id: 'KVN-0042',
  checkout_id: 'b877a08a-5022-46f8-8f6b-383cf8c45d9e',
  payment_method: 'CREDIT_CARD',
  status: 'APPROVED',
  type: 'ONE_TIME',
  total_price: 'R$ 695,80',
  created_at: '2026-12-06T12:00:00.000Z',
  customer: {
    name: 'Fulano de Tal',
    email: 'Fulano@Exemplo.COM ',
    phone_number: '(11) 98877-6655',
    document: '123.456.789-09',
  },
  payment: {method: 'CREDIT_CARD', installments: 12, finished_at: '2026-12-06T12:00:30.000Z'},
  products: [
    {id: 'p1', offer_id: 'b877a08a', name: 'LTG - Low Ticket Global', price: 'R$ 397,90', is_order_bump: false},
    {id: 'p2', offer_id: '48ccb417', name: 'RatoAds Vitalício', price: 'R$ 297,90', is_order_bump: true},
  ],
  utm: {utm_source: 'instagram', utm_medium: 'cpc', utm_campaign: 'ctv4-dez'},
};

test('a Kirvano é uma plataforma conhecida do CRM', () => {
  assert.equal(NOME_PLATAFORMA.kirvano, 'Kirvano');
});

/* O ponto mais importante do arquivo. A Kirvano manda o bump como item da
   MESMA venda; o CRM guarda uma linha por produto. Juntar poria os R$ 297,90
   do RatoAds dentro do faturamento do LTG. */
test('venda com order bump vira DUAS linhas, cada uma com o seu dinheiro', () => {
  const vendas = normalize(vendaComBump, 'webhook');
  assert.equal(vendas.length, 2);

  const [principal, bump] = vendas;
  assert.equal(principal.productName, 'LTG - Low Ticket Global');
  assert.equal(principal.grossCents, 39790);
  assert.equal(bump.productName, 'RatoAds Vitalício');
  assert.equal(bump.grossCents, 29790);

  // O total do pedido não pode entrar de novo em nenhuma das duas.
  assert.equal(principal.grossCents + bump.grossCents, 69580);
});

test('as duas linhas têm orderId diferente, senão uma apaga a outra', () => {
  const [principal, bump] = normalize(vendaComBump, 'webhook');
  assert.equal(principal.orderId, 'KVN-0042');
  assert.equal(bump.orderId, 'KVN-0042:48ccb417');
  assert.notEqual(principal.orderId, bump.orderId);
});

test('dinheiro em texto vira centavos, e não zero', () => {
  const [principal] = normalize(vendaComBump, 'webhook');
  assert.equal(principal.grossCents, 39790);

  const milhar = normalize(
    {...vendaComBump, products: [{id: 'm', offer_id: 'o', name: 'Mentoria', price: 'R$ 6.000,00'}]},
    'webhook',
  );
  // O ponto é separador de milhar: "R$ 6.000,00" é seis mil, não seis.
  assert.equal(milhar[0].grossCents, 600000);
});

test('o comprador sai normalizado como nas outras plataformas', () => {
  const [p] = normalize(vendaComBump, 'webhook');
  assert.equal(p.buyer.email, 'fulano@exemplo.com');
  assert.equal(p.buyer.phone, '+5511988776655');
  assert.equal(p.buyer.document, '12345678909');
  assert.equal(p.buyer.name, 'Fulano de Tal');
});

/* Pix gerado é a maior parte do volume de um low ticket e quase nunca é pago.
   Contar como aprovada inflaria o faturamento em dezenas por cento. */
test('Pix gerado é PENDENTE, não aprovada', () => {
  const [p] = normalize({...vendaComBump, event: 'PIX_GENERATED'}, 'webhook');
  assert.equal(p.status, 'pendente');
  assert.equal(p.paidAt, null);
});

test('cada evento cai no status certo', () => {
  const de = (event: string) => normalize({...vendaComBump, event}, 'webhook')[0]?.status;
  assert.equal(de('SALE_APPROVED'), 'aprovada');
  assert.equal(de('SUBSCRIPTION_RENEWED'), 'aprovada');
  assert.equal(de('SALE_REFUNDED'), 'reembolsada');
  assert.equal(de('SALE_CHARGEBACK'), 'chargeback');
  assert.equal(de('SALE_REFUSED'), 'recusada');
  assert.equal(de('SUBSCRIPTION_CANCELED'), 'cancelada');
  assert.equal(de('PIX_EXPIRED'), 'cancelada');
});

/* Contrato sem schema publicado: evento que a Kirvano criar depois não pode
   virar "pendente" calado se o nome diz que foi aprovado. */
test('evento desconhecido cai no texto antes de virar pendente', () => {
  assert.equal(statusDoEvento('SALE_SOMETHING_APPROVED'), 'aprovada');
  assert.equal(statusDoEvento('ALGO_REFUNDED'), 'reembolsada');
  assert.equal(statusDoEvento('EVENTO_QUE_NAO_EXISTE'), 'pendente');
});

test('carrinho abandonado não é venda e não vira linha nenhuma', () => {
  assert.equal(normalize({...vendaComBump, event: 'ABANDONED_CART'}, 'webhook').length, 0);
});

/* Sem chave não dá para deduplicar, e gravar sem chave é duplicar na primeira
   reentrega da plataforma. */
test('evento sem sale_id é descartado em vez de gravado', () => {
  const {sale_id: _fora, checkout_id: _tambem, ...semId} = vendaComBump;
  assert.equal(normalize(semId, 'webhook').length, 0);
  assert.equal(saleId(semId), '');
});

/* A mesma venda volta aprovada, reembolsada e em chargeback com o MESMO
   sale_id. Com a chave sendo só o id, o reembolso seria descartado como
   repetição e o acesso ficaria liberado para quem pediu o dinheiro de volta. */
test('a chave do evento separa aprovação de reembolso da mesma venda', () => {
  const hash = 'a'.repeat(64);
  const aprovada = idDoEvento('kirvano', vendaComBump, hash);
  const reembolso = idDoEvento('kirvano', {...vendaComBump, event: 'SALE_REFUNDED'}, hash);

  assert.equal(aprovada, 'venda:KVN-0042:SALE_APPROVED');
  assert.notEqual(aprovada, reembolso);
  // Reentrega do mesmo evento continua sendo o mesmo id: é isso que deixa a
  // Kirvano retentar sem duplicar a venda.
  assert.equal(idDoEvento('kirvano', vendaComBump, hash), aprovada);
});

/* Os produtos da Kirvano são os MESMOS da Cakto, com os mesmos nomes. Se a
   regra de linha fosse outra, a mesma venda entraria numa linha na Cakto e
   noutra na Kirvano durante a convivência das duas plataformas. */
test('a linha do produto é a mesma da Cakto', () => {
  assert.equal(lineForPlatform('kirvano', 'LTG - Low Ticket Global'), 'LTG');
  assert.equal(lineForPlatform('kirvano', 'RatoAds Vitalício'), 'RATO_ADS');
  assert.equal(lineForPlatform('kirvano', 'Low Ticket Automatizado'), 'LTA');
  assert.equal(lineForPlatform('kirvano', 'Mentoria - AdsBorba'), 'MENTORIA');
  // O preço decide o que o nome não entrega, igual à Cakto.
  assert.equal(lineForPlatform('kirvano', 'FE Acompanhamento Individual', 570000), 'MENTORIA');
});

test('venda sem lista de produtos ainda é gravada, com o total do pedido', () => {
  const {products: _fora, ...semLista} = vendaComBump;
  const vendas = normalize({...semLista, product_name: 'Produto Avulso'}, 'webhook');
  assert.equal(vendas.length, 1);
  assert.equal(vendas[0].grossCents, 69580);
  assert.equal(vendas[0].productName, 'Produto Avulso');
});

test('a taxa fica só na linha principal, e não uma vez por item', () => {
  const vendas = normalize({...vendaComBump, fee: 'R$ 34,10'}, 'webhook');
  assert.equal(vendas[0].feeCents, 3410);
  assert.equal(vendas[1].feeCents, 0);
  assert.equal(vendas[0].netCents, 39790 - 3410);
});

/* Enquanto a Kirvano não mandar rateio, TUDO é dele. É melhor assumir isso e
   corrigir na reconciliação do que inventar um rateio que ninguém conferiu. */
test('sem rateio da plataforma, o líquido é bruto menos taxa e parceiro é zero', () => {
  const [p] = normalize(vendaComBump, 'webhook');
  assert.equal(p.partnerCents, 0);
  assert.equal(p.netCents, p.grossCents - p.feeCents);
});

test('quando o rateio vier, ele é respeitado', () => {
  const [p] = normalize(
    {...vendaComBump, commissions: [
      {type: 'producer', value: 'R$ 238,74'},
      {type: 'coproducer', value: 'R$ 159,16'},
    ]},
    'webhook',
  );
  assert.equal(p.netCents, 23874);
  assert.equal(p.partnerCents, 15916);
});
