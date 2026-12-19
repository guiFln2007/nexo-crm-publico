import test from 'node:test';
import assert from 'node:assert/strict';
import {b64urlParaBytes, bytesParaB64url, cifrar} from '../lib/push';

// A cifragem do Web Push é um daqueles códigos em que todo erro é silencioso:
// o serviço de push aceita o POST, responde 201, e o celular simplesmente não
// mostra nada. Não há mensagem de erro em lugar nenhum.
//
// Por isso o teste é contra o vetor de exemplo da própria RFC 8291 (seção 5):
// com o par efêmero e o salt do documento, o corpo cifrado tem de sair byte a
// byte igual ao que o documento publica.

const EXEMPLO = {
 uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
 authSecret: 'BTBZMqHH6r4Tts7J_aSIgg', // gitleaks:allow (vetor público da RFC 8291)
 asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
 asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
 salt: 'DGv6ra1nlYgDCS1FRnbzlw',
 texto: 'When I grow up, I want to be a watermelon',
 corpo: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

async function parEfemeroDoExemplo() {
 const ponto = b64urlParaBytes(EXEMPLO.asPublic);
 const privada = await crypto.subtle.importKey(
  'jwk',
  {kty: 'EC', crv: 'P-256', d: EXEMPLO.asPrivate,
   x: bytesParaB64url(ponto.slice(1, 33)), y: bytesParaB64url(ponto.slice(33, 65)), ext: true},
  {name: 'ECDH', namedCurve: 'P-256'}, false, ['deriveBits'],
 );
 return {privada, publica: ponto, salt: b64urlParaBytes(EXEMPLO.salt)};
}

test('o corpo cifrado bate byte a byte com o exemplo da RFC 8291', async () => {
 const corpo = await cifrar(EXEMPLO.texto, EXEMPLO.uaPublic, EXEMPLO.authSecret, await parEfemeroDoExemplo());
 assert.equal(bytesParaB64url(corpo), EXEMPLO.corpo);
});

test('o cabeçalho do corpo tem a forma que o navegador espera', async () => {
 const corpo = await cifrar('venda nova', EXEMPLO.uaPublic, EXEMPLO.authSecret);
 // salt (16) | tamanho do registro (4) | tamanho da chave (1) | chave (65)
 assert.equal(corpo.length > 86, true);
 const tamanhoRegistro = new DataView(corpo.buffer, corpo.byteOffset + 16, 4).getUint32(0);
 assert.equal(tamanhoRegistro, 4096);
 assert.equal(corpo[20], 65, 'o ponto P-256 não comprimido tem 65 bytes');
 assert.equal(corpo[21], 4, 'e começa com 0x04');
});

test('cada mensagem usa salt e par efêmero próprios', async () => {
 const a = await cifrar('igual', EXEMPLO.uaPublic, EXEMPLO.authSecret);
 const b = await cifrar('igual', EXEMPLO.uaPublic, EXEMPLO.authSecret);
 // Mesmo texto, corpos diferentes: reaproveitar material permitiria relacionar
 // dois envios para o mesmo aparelho.
 assert.notEqual(bytesParaB64url(a), bytesParaB64url(b));
});

test('base64url vai e volta sem perder byte', () => {
 const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
 assert.deepEqual([...b64urlParaBytes(bytesParaB64url(bytes))], [...bytes]);
 // Sem padding e sem + ou /, que quebram em cabeçalho HTTP e em URL.
 assert.equal(/^[A-Za-z0-9_-]*$/.test(bytesParaB64url(bytes)), true);
});

// --- A trava que impede onze mil notificações --------------------------------
import {montarAviso, vendaMereceAviso} from '../lib/integracoes/avisar-venda';
import {nomeCurto} from '../lib/crm';

const AGORA = Date.parse('2026-11-19T20:00:00.000Z');
const venda = (over: Partial<Parameters<typeof vendaMereceAviso>[0]> = {}) => ({
 platform: 'cakto', orderId: 'ord-1', productExternalId: 'p1', productName: 'Mentoria - AdsBorba',
 grossCents: 605853, discountCents: 0, feeCents: 5450, partnerCents: 51188, netCents: 51187,
 currency: 'BRL', paymentMethod: 'pix', installmentCount: 1,
 status: 'aprovada', rawStatus: 'paid',
 createdAt: '2026-11-19T19:59:00.000Z', paidAt: '2026-11-19T19:59:30.000Z',
 refundedAt: null, chargebackAt: null, canceledAt: null,
 utm: {source: null, medium: null, campaign: null, term: null, content: null},
 financingStatus: null,
 buyer: {name: 'Fulano de Tal Silva', email: 'f@example.com', phone: null, document: null},
 installments: [], origin: 'webhook',
 ...over,
} as Parameters<typeof vendaMereceAviso>[0]);

test('venda paga agora avisa', () => {
 assert.equal(vendaMereceAviso(venda(), true, AGORA), true);
});

test('importação histórica não avisa nada', () => {
 // É este o caso que importa: a primeira varredura da conta passa pelo mesmo
 // caminho com onze mil pedidos pagos em anos diferentes.
 assert.equal(vendaMereceAviso(venda({paidAt: '2026-03-02T10:00:00.000Z'}), true, AGORA), false);
 assert.equal(vendaMereceAviso(venda({paidAt: '2026-11-18T19:00:00.000Z'}), true, AGORA), false, '25 horas atrás já é importação atrasada');
});

test('boleto que a sondagem traz duas horas depois ainda avisa', () => {
 // 14/12: a TMB atualizou o status com atraso e a janela de 1h engoliu o aviso.
 assert.equal(vendaMereceAviso(venda({paidAt: '2026-11-19T17:45:00.000Z'}), true, AGORA), true);
});

test('venda que o CRM já tinha aprovada não avisa de novo', () => {
 assert.equal(vendaMereceAviso(venda(), false, AGORA), false);
});

test('pendente, recusada e estornada não avisam', () => {
 for (const status of ['pendente', 'recusada', 'reembolsada', 'chargeback', 'cancelada'] as const) {
  assert.equal(vendaMereceAviso(venda({status}), true, AGORA), false, status);
 }
});

test('pedido sem data de pagamento não avisa', () => {
 assert.equal(vendaMereceAviso(venda({paidAt: null}), true, AGORA), false);
 assert.equal(vendaMereceAviso(venda({paidAt: 'ontem'}), true, AGORA), false);
});

test('data no futuro é relógio errado da plataforma, não venda de amanhã', () => {
 assert.equal(vendaMereceAviso(venda({paidAt: '2026-11-20T08:00:00.000Z'}), true, AGORA), false);
 // Um minuto de folga passa: relógio de servidor nunca bate no segundo.
 assert.equal(vendaMereceAviso(venda({paidAt: '2026-11-19T20:00:30.000Z'}), true, AGORA), true);
});

// `toLocaleString('pt-BR')` separa o símbolo do número com espaço NÃO
// QUEBRÁVEL (U+00A0), e não com espaço comum. Comparar com espaço comum falha
// num diff que parece idêntico na tela — foi o que aconteceu aqui.
const NB = ' ';

test('o aviso diz o valor, o produto e quem comprou', () => {
 const a = montarAviso(venda(), {grossCents: 605853, originalCurrency: null, originalGrossCents: null});
 assert.equal(a.titulo, `Venda nova · R$${NB}6.058,53`);
 assert.equal(a.texto, 'Mentoria - AdsBorba · Fulano Tal · Cakto');
 assert.equal(a.tag, 'nexo-venda', 'mesma tag não empilha três avisos na bandeja');
});

test('venda em dólar mostra o dólar e o real no aviso', () => {
 const a = montarAviso(venda({currency: 'USD'}), {grossCents: 605853, originalCurrency: 'USD', originalGrossCents: 107924});
 assert.equal(a.titulo, `Venda nova · US$${NB}1.079,24 ≈ R$${NB}6.058,53`);
});

test('nome curto pula preposição em vez de parar nela', () => {
 const casos: [string, string][] = [
  ['Fulano de Tal Silva', 'Fulano Tal'],
  ['Maria Souza', 'Maria Souza'],
  ['João', 'João'],
  ['Ana da Silva', 'Ana Silva'],
  ['Pedro dos Santos Lima', 'Pedro Santos'],
  ['  Carlos   Eduardo  ', 'Carlos Eduardo'],
  ['Rita de', 'Rita'],
  ['', ''],
 ];
 for (const [entrada, esperado] of casos) assert.equal(nomeCurto(entrada), esperado, entrada);
});
