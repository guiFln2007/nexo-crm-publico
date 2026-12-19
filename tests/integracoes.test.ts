import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState} from '../lib/crm';
import {normalize as normalizeCakto} from '../lib/integracoes/cakto';
import {guessLine, lineForPlatform} from '../lib/integracoes/tipos';
import {TETO_LOW_TICKET, ehTicketDeMentoria} from '../lib/integracoes/gravar';
import {contasInstagram,ingestWhatsappWebhook,normalizeWhatsappWebhook,whatsappBindings} from '../lib/integracoes/meta';
import {ingestInstagramWebhook} from '../lib/instagram-ingest';

// --- Repartição de comissão da Cakto ----------------------------------------
const pedidoBase={id:'ord-1',amount:'397.90',fees:'0.99',discount:'0.00',status:'paid',currency:'BRL',
 paymentMethod:'pix',installments:1,createdAt:'2026-11-04T15:06:34-03:00',paidAt:'2026-11-04T15:06:52-03:00',
 product:{id:'prod-1',name:'LTG'},customer:{name:'Fulano',email:'f@example.com'}};

test('comissão da Cakto é lida tanto pela API quanto pelo webhook',()=>{
 // API: commissionValue. Webhook: totalAmount. O mesmo pedido, dois nomes.
 const api=normalizeCakto({...pedidoBase,commissions:[{type:'producer',commissionPercentage:100,commissionValue:'395.92',commissionAdditionalInstallmentInterest:0}]},'api');
 const hook=normalizeCakto({...pedidoBase,commissions:[{type:'producer',percentage:100,totalAmount:395.92}]},'webhook');
 assert.equal(api.netCents,39592);
 assert.equal(hook.netCents,39592,'webhook não pode gravar líquido zero');
 assert.equal(hook.partnerCents,0);
});

test('coprodução sai do líquido dele nas duas origens',()=>{
 const linhasApi=[{type:'producer',commissionValue:'316.74'},{type:'affiliate',commissionValue:'79.18'}];
 const linhasHook=[{type:'producer',totalAmount:316.74},{type:'affiliate',totalAmount:79.18}];
 for (const [origem,linhas] of [['api',linhasApi],['webhook',linhasHook]] as const) {
  const s=normalizeCakto({...pedidoBase,commissions:linhas},origem);
  assert.equal(s.netCents,31674,`${origem}: a parte dele é a comissão de produtor`);
  assert.equal(s.partnerCents,7918,`${origem}: o resto é do parceiro`);
 }
});

test('pedido sem linha de produtor cai no bruto menos taxa, não em zero',()=>{
 const s=normalizeCakto({...pedidoBase,commissions:[]},'webhook');
 assert.equal(s.netCents,39691);
});

// --- Conversas pela Meta: WhatsApp Cloud API ---------------------------------
const AGORA=Date.parse('2026-11-12T12:00:00Z');
const SEGUNDOS=String(Math.floor((AGORA-60_000)/1000));
const NUMERO='109876543210';
const LEAD='5548900000002';
const CONTAS=[{phoneNumberId:NUMERO,project:'Meu projeto',display:'+55 48 90000-0001'}];

const corpoWhats=(valor:Record<string,unknown>)=>({
 object:'whatsapp_business_account',
 entry:[{id:'WABA-1',changes:[{field:'messages',value:{
  messaging_product:'whatsapp',
  metadata:{display_phone_number:'5548900000001',phone_number_id:NUMERO},
  ...valor,
 }}]}],
});

const mensagem=(id:string,texto:string)=>({
 contacts:[{profile:{name:'Fulano de Tal'},wa_id:LEAD}],
 messages:[{from:LEAD,id,timestamp:SEGUNDOS,type:'text',text:{body:texto}}],
});

test('WHATSAPP_ACCOUNTS_JSON recusa número ou operação repetidos',()=>{
 assert.equal(whatsappBindings(undefined).length,0);
 assert.equal(whatsappBindings(JSON.stringify(CONTAS)).length,1);
 assert.throws(()=>whatsappBindings(JSON.stringify([CONTAS[0],{phoneNumberId:NUMERO,project:'Outra'}])));
 assert.throws(()=>whatsappBindings(JSON.stringify([{phoneNumberId:'abc',project:'Meu projeto'}])));
 assert.throws(()=>whatsappBindings(JSON.stringify([{phoneNumberId:NUMERO}])));
});

test('mensagem só entra pelo número cadastrado, e a operação vem da configuração',async()=>{
 const certo=await normalizeWhatsappWebhook(corpoWhats(mensagem('wamid.A','Quero a mentoria')),CONTAS,AGORA);
 assert.equal(certo.events.length,1);
 assert.equal(certo.events[0].project,'Meu projeto');
 assert.equal(certo.events[0].channel,'WhatsApp');
 assert.equal(certo.events[0].phone,`+${LEAD}`);
 assert.equal(certo.events[0].name,'Fulano de Tal');

 // Outro número do mesmo aplicativo não derrama lead na operação errada.
 const outro=await normalizeWhatsappWebhook(corpoWhats(mensagem('wamid.B','oi')),[{phoneNumberId:'999999999',project:'Meu projeto'}],AGORA);
 assert.equal(outro.events.length,0);
 assert.equal(outro.ignored,1);
});

test('recibo de entrega, mídia sem legenda e evento do futuro não viram lead',async()=>{
 const recibo=await normalizeWhatsappWebhook(corpoWhats({statuses:[{id:'wamid.A',status:'delivered'}]}),CONTAS,AGORA);
 assert.equal(recibo.events.length,0);

 const midia=await normalizeWhatsappWebhook(corpoWhats({
  messages:[{from:LEAD,id:'wamid.C',timestamp:SEGUNDOS,type:'image',image:{id:'media-1'}}],
 }),CONTAS,AGORA);
 assert.equal(midia.events.length,1);
 assert.match(midia.events[0].message,/imagem recebida no WhatsApp/i);

 const futuro=await normalizeWhatsappWebhook(corpoWhats({
  messages:[{from:LEAD,id:'wamid.D',timestamp:String(Math.floor(AGORA/1000)+3600),type:'text',text:{body:'oi'}}],
 }),CONTAS,AGORA);
 assert.equal(futuro.events.length,0);
 assert.equal(futuro.ignored,1);
});

test('direct do WhatsApp cria o lead uma vez e a reentrega não duplica',async()=>{
 const inicial=emptyState({userId:'u1',displayName:'Eu',email:'eu@example.com'});inicial.settings.instagramDms=true;
 const primeira=await ingestWhatsappWebhook(inicial,corpoWhats(mensagem('wamid.A','Quero a mentoria')),CONTAS,AGORA);
 assert.equal(primeira.accepted,1);
 assert.equal(primeira.state.deals.length,1);
 assert.equal(primeira.state.deals[0].stage,'conversation');
 assert.equal(primeira.state.deals[0].source,'WhatsApp');
 assert.equal(primeira.state.messages.filter(m=>m.direction==='in').length,1);
 assert.equal(primeira.state.integrations['Meu projeto::WhatsApp'].channel,'WhatsApp');
 assert.ok(primeira.state.integrations['Meu projeto::WhatsApp'].lastWebhookAt);

 const reentrega=await ingestWhatsappWebhook(primeira.state,corpoWhats(mensagem('wamid.A','Quero a mentoria')),CONTAS,AGORA);
 assert.equal(reentrega.accepted,0);
 assert.equal(reentrega.duplicates,1);
 assert.equal(reentrega.state.deals.length,1);
 assert.equal(reentrega.state.messages.length,1);
});

test('resposta dada pelo celular entra como saída e nunca abre oportunidade',async()=>{
 const inicial=emptyState({userId:'u1',displayName:'Eu',email:'eu@example.com'});inicial.settings.instagramDms=true;
 const echoSozinho=await ingestWhatsappWebhook(inicial,corpoWhats({
  message_echoes:[{to:LEAD,id:'wamid.E1',timestamp:SEGUNDOS,type:'text',text:{body:'Bom dia!'}}],
 }),CONTAS,AGORA);
 assert.equal(echoSozinho.accepted,0);
 assert.equal(echoSozinho.echoes,0,'sem card, a própria resposta não pode criar lead');
 assert.equal(echoSozinho.state.deals.length,0);

 const comLead=await ingestWhatsappWebhook(inicial,corpoWhats(mensagem('wamid.A','Quero a mentoria')),CONTAS,AGORA);
 const comResposta=await ingestWhatsappWebhook(comLead.state,corpoWhats({
  message_echoes:[{to:LEAD,id:'wamid.E1',timestamp:SEGUNDOS,type:'text',text:{body:'Bom dia! Me conta do seu negócio.'}}],
 }),CONTAS,AGORA);
 assert.equal(comResposta.echoes,1);
 assert.equal(comResposta.state.deals.length,1);
 const saida=comResposta.state.messages.filter(m=>m.direction==='out');
 assert.equal(saida.length,1);
 assert.match(saida[0].text,/Me conta do seu negócio/);

 // A mesma confirmação chegando de novo não repete a mensagem.
 const repetida=await ingestWhatsappWebhook(comResposta.state,corpoWhats({
  message_echoes:[{to:LEAD,id:'wamid.E1',timestamp:SEGUNDOS,type:'text',text:{body:'Bom dia! Me conta do seu negócio.'}}],
 }),CONTAS,AGORA);
 assert.equal(repetida.echoes,0);
 assert.equal(repetida.state.messages.filter(m=>m.direction==='out').length,1);
});

// --- Conversas pela Meta: Instagram Direct ----------------------------------
// O mesmo perfil tem id diferente conforme o caminho da API: o login unificado
// devolve a conta de negócio (1784…) e o Instagram Login devolve um id com
// escopo do app. Cadastrar os dois evita descartar direct calado.
const IG_NEGOCIO='17841439366763237';
const IG_ESCOPO='27253980864258323';
const IG_CONTAS=[
 {accountId:IG_NEGOCIO,project:'Meu projeto',username:'@adsborba'},
 {accountId:IG_ESCOPO,project:'Meu projeto',username:'@adsborba'},
];

const corpoDirect=(contaId:string,mid:string,texto:string)=>({
 object:'instagram',
 entry:[{id:contaId,time:AGORA,messaging:[{
  sender:{id:'987654321098765'},
  recipient:{id:contaId},
  timestamp:AGORA-30000,
  message:{mid,text:texto},
 }]}],
});

test('duas contas podem apontar para a mesma operação',()=>{
 const contas=contasInstagram(JSON.stringify(IG_CONTAS));
 assert.equal(contas.length,2);
 assert.deepEqual(contas.map(c=>c.project),['Meu projeto','Meu projeto']);
 // id repetido continua recusado: isso seria erro de cadastro, não dois caminhos.
 assert.throws(()=>contasInstagram(JSON.stringify([IG_CONTAS[0],IG_CONTAS[0]])));
 assert.throws(()=>contasInstagram(JSON.stringify([{accountId:'abc',project:'Meu projeto'}])));
 assert.equal(contasInstagram(undefined).length,0);
});

test('direct entra pelo id de negócio e pelo id com escopo do app',async()=>{
 for (const conta of [IG_NEGOCIO,IG_ESCOPO]) {
  const inicial=emptyState({userId:'u1',displayName:'Eu',email:'eu@example.com'});inicial.settings.instagramDms=true;
  const r=await ingestInstagramWebhook(inicial,corpoDirect(conta,`mid.${conta}`,'Quero saber da mentoria'),IG_CONTAS,AGORA);
  assert.equal(r.accepted,1,`conta ${conta} tinha que ser aceita`);
  assert.equal(r.state.dms?.[0].channel,'Instagram');
  assert.equal(r.state.dms?.[0].project,'Meu projeto');
  assert.equal(r.state.dms![0].mensagens.filter(m=>m.direction==='in').length,1);
 }
});

test('direct de conta não cadastrada não vira lead',async()=>{
 const inicial=emptyState({userId:'u1',displayName:'Eu',email:'eu@example.com'});inicial.settings.instagramDms=true;
 const r=await ingestInstagramWebhook(inicial,corpoDirect('17841000000000000','mid.estranho','oi'),IG_CONTAS,AGORA);
 assert.equal(r.accepted,0);
 assert.equal(r.state.deals.length,0);
});

test('reentrega do mesmo direct não duplica',async()=>{
 const inicial=emptyState({userId:'u1',displayName:'Eu',email:'eu@example.com'});inicial.settings.instagramDms=true;
 const corpo=corpoDirect(IG_NEGOCIO,'mid.repetido','Oi');
 const primeira=await ingestInstagramWebhook(inicial,corpo,IG_CONTAS,AGORA);
 assert.equal(primeira.accepted,1);
 const segunda=await ingestInstagramWebhook(primeira.state,corpo,IG_CONTAS,AGORA);
 assert.equal(segunda.accepted,0);
 assert.equal(segunda.duplicates,1);
 assert.equal(segunda.state.dms?.length,1);
 assert.equal(segunda.state.dms![0].mensagens.length,1);
});

// --- Lote de ids por statement ----------------------------------------------
import {emLotes} from '../lib/integracoes/gravar';

test('lista grande vira lotes que o D1 aceita, sem perder nem repetir id',()=>{
 const ids=Array.from({length:457},(_,i)=>`id-${i}`);
 const lotes=emLotes(ids);
 assert.equal(lotes.length,10,'457 ids em lotes de 50');
 assert.ok(lotes.every(l=>l.length<=50),'nenhum lote passa do teto');
 assert.deepEqual(lotes.flat(),ids,'ordem e conteúdo intactos');
 assert.equal(new Set(lotes.flat()).size,ids.length,'nenhum id repetido');
});

test('lista curta continua num lote só, e lista vazia não gera statement',()=>{
 assert.deepEqual(emLotes(['a','b']),[['a','b']]);
 assert.deepEqual(emLotes([]),[]);
});

// --- Fuso da TMB -------------------------------------------------------------
import {dataDaTmb} from '../lib/integracoes/tmb';

test('data da TMB sem fuso é hora de Brasília, não do servidor',()=>{
 // Este é o caso real: `criado_em` vem com -03:00 e `data_efetivado` vem sem
 // nada. Lido como UTC (que é o fuso do Worker), o pagamento era carimbado 3h
 // antes de acontecer — e saía ANTES da criação do pedido, o que é impossível.
 assert.equal(dataDaTmb('2026-11-18T19:19:30.788894'),'2026-11-18T22:19:30.788Z');
 assert.equal(dataDaTmb('2026-11-18T19:17:43.564534-03:00'),'2026-11-18T22:17:43.564Z');
 // Pedido 2383378: a efetivação tem de cair DEPOIS da criação.
 const criado=Date.parse(dataDaTmb('2026-11-18T19:17:43.564534-03:00')!);
 const pago=Date.parse(dataDaTmb('2026-11-18T19:19:30.788894')!);
 assert.ok(pago>criado,'pagamento depois da criação');
 assert.equal(Math.round((pago-criado)/60000),2,'e a distância real entre os dois é de 2 minutos');
 // Quem já manda em UTC continua valendo em UTC.
 assert.equal(dataDaTmb('2026-11-18T19:19:30Z'),'2026-11-18T19:19:30.000Z');
 assert.equal(dataDaTmb(null),null);
 assert.equal(dataDaTmb(''),null);
});

// --- Varredura da Cakto: moeda, data de pagamento e reúso do token ----------
//
// O que estes testes protegem: em 19/11 uma Mentoria de US$ 1.079,24 ficou fora
// do CRM porque `/orders/` só devolve BRL quando ninguém pede moeda, e o token
// era pedido de novo a cada rodada até a Cakto responder 429 por dezenove horas.
test('credencial recusada diz o motivo que a Cakto deu',async()=>{
 process.env.CAKTO_CLIENT_ID='id-de-teste';
 process.env.CAKTO_CLIENT_SECRET='segredo-errado';
 const {token}=await import('../lib/integracoes/cakto');
 const originalFetch=globalThis.fetch;
 globalThis.fetch=(async()=>new Response('{"error":"invalid_client"}',{status:401})) as typeof fetch;
 try {
  await assert.rejects(token(),(e:Error)=>e.message.includes('401')&&e.message.includes('invalid_client'));
 } finally { globalThis.fetch=originalFetch; }
});

test('a varredura pede as duas moedas, a data de pagamento, e reusa o token',async()=>{
 process.env.CAKTO_CLIENT_ID='id-de-teste';
 process.env.CAKTO_CLIENT_SECRET='segredo-de-teste';
 const cakto=await import('../lib/integracoes/cakto');
 const chamadas:string[]=[];
 const originalFetch=globalThis.fetch;
 globalThis.fetch=(async(entrada:any)=>{
  const url=String(entrada instanceof URL?entrada:entrada.url??entrada);
  chamadas.push(url);
  if (url.includes('/token/')) return new Response(JSON.stringify({access_token:'tk',expires_in:36000}),{status:200});
  return new Response(JSON.stringify({count:0,next:null,results:[]}),{status:200});
 }) as typeof fetch;
 try {
  await cakto.eachOrderPage(async()=>{},{currency:'USD',createdAt__gte:'2026-11-01T00:00:00Z'});
  await cakto.eachOrderPage(async()=>{},{paidAt__gte:'2026-11-01T00:00:00Z'});
 } finally { globalThis.fetch=originalFetch; }

 const pedidos=chamadas.filter(u=>u.includes('/orders/'));
 assert.equal(pedidos.length,2);
 assert.ok(pedidos[0].includes('currency=USD'),'a moeda tem de ir na query, senão venda em dólar é invisível');
 assert.ok(pedidos[0].includes('createdAt__gte='));
 assert.ok(pedidos[1].includes('paidAt__gte='),'venda paga hoje e criada antes da janela só aparece por aqui');
 assert.equal(chamadas.filter(u=>u.includes('/token/')).length,1,'o token é pedido uma vez, não por chamada');
});

// --- a linha do produto: nome primeiro, PREÇO quando o nome não entrega -----
//
// O caso que escreveu este teste: em 26/11 a Cakto vendeu "FE Acompanhamento
// Individual - AdsBorba" por R$ 3.719,19 — primeira venda do produto, nome sem
// a palavra "mentoria". O catálogo deixou o produto "a classificar", e venda de
// produto a classificar não entra no CRM: o dinheiro ficou invisível esperando
// alguém abrir o painel. Era do MESMO comprador que levou uma Mentoria LTA de
// R$ 2.100 na TMB cinco minutos antes.
test('oferta nova de ticket alto entra como mentoria sem ninguém classificar', () => {
 // Sem o preço, o nome não tem como saber.
 assert.equal(guessLine('FE Acompanhamento Individual - AdsBorba'), 'A_CLASSIFICAR');
 // Com o preço, tem.
 assert.equal(lineForPlatform('cakto', 'FE Acompanhamento Individual - AdsBorba', 371919), 'MENTORIA');
 assert.equal(ehTicketDeMentoria(371919), true);
});

test('low ticket continua low ticket, e o nome continua mandando', () => {
 // O teto fica no vão entre as duas faixas desta conta: o low ticket mais caro
 // é o LTG a R$ 345,14 e a mentoria mais barata é R$ 2.100.
 assert.equal(TETO_LOW_TICKET, 100_000);
 assert.equal(ehTicketDeMentoria(34514), false);
 assert.equal(lineForPlatform('cakto', 'Oferta nova qualquer', 34514), 'A_CLASSIFICAR', 'barato e sem nome conhecido continua esperando decisão');
 assert.equal(lineForPlatform('cakto', 'LTG - Low Ticket Global', 345_14), 'LTG');
 // Preço alto NÃO reclassifica quem o nome já sabe de quem é.
 assert.equal(lineForPlatform('cakto', 'RatoAds Vitalício', 150_000), 'RATO_ADS');
 assert.equal(lineForPlatform('cakto', 'LTG - Low Ticket Global', 150_000), 'LTG');
 // Na TMB tudo é mentoria, com preço ou sem.
 assert.equal(lineForPlatform('tmb', 'Qualquer coisa', 100), 'MENTORIA');
});
