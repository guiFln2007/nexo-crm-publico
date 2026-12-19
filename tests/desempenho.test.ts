// O que cada número do painel de desempenho significa, em cenário montado.
//
// A regra que estes testes existem para travar é uma só: conta-se pelo
// HISTÓRICO do card, na data do evento, e não pela coluna em que ele está
// agora. Card que teve a call na segunda e virou WIN na quarta tem de contar
// nas duas coisas — uma call feita e uma venda —, e é exatamente isso que a
// contagem por coluna atual perdia.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { calcularDesempenho, passagens } from "../lib/desempenho";
import type { Deal, State } from "../lib/crm";

let seq = 0;
const id = () => `x${++seq}`;

type Passo = { at: string; text: string };

function lead(p: Partial<Deal> & { passos?: Passo[] }): Deal {
  const { passos = [], ...resto } = p;
  return {
    id: p.id ?? id(), contactId: p.contactId ?? "c1", stage: p.stage ?? "conversation",
    source: "Instagram", project: p.project ?? "Mentoria", product: "", campaign: "",
    ownerId: "", sdrId: "", closerId: "", value: 0, tags: [], notes: "",
    createdAt: p.createdAt ?? "2026-11-02T10:00:00.000Z", updatedAt: "2026-11-02T10:00:00.000Z",
    // O CRM empilha o histórico do mais novo para o mais antigo; os cenários
    // são escritos na ordem em que aconteceram e invertidos aqui, para o teste
    // exercitar a mesma leitura que a tela faz.
    history: [...passos].reverse().map((x) => ({ id: id(), at: x.at, actor: "Teste", text: x.text })),
    attachments: [], fields: {}, ...resto,
  } as Deal;
}

function estado(deals: Deal[], extras: Partial<State> = {}): State {
  return {
    projects: ["Mentoria"], members: [
      { id: "cl1", name: "Caio", email: "caio@x.com", role: "Closer", active: true, allLeads: false, finance: false, export: false },
      { id: "cl2", name: "Felipe", email: "felipe@x.com", role: "Closer", active: true, allLeads: false, finance: false, export: false },
      { id: "sd1", name: "Ana", email: "ana@x.com", role: "SDR", active: true, allLeads: false, finance: false, export: false },
    ],
    contacts: [{ id: "c1", name: "Fulano de Tal" }],
    deals, meetings: [], tasks: [], messages: [], sales: [], feedback: [],
    ...extras,
  } as unknown as State;
}

const JANELA = { de: "2026-11-01", ate: "2026-11-30" };

// ---------------------------------------------------------------------------
test("call feita continua contando depois que o card vira WIN", () => {
  const d = lead({
    closerId: "cl1", stage: "won",
    passos: [
      { at: "2026-11-09T14:00:00.000Z", text: "Movido de Call agendada para Call feita." },
      { at: "2026-11-11T16:00:00.000Z", text: "Call fechada: fechou na hora." },
    ],
  });
  const r = calcularDesempenho(estado([d]), [], JANELA);
  const caio = r.closers.find((c) => c.id === "cl1")!;
  assert.equal(caio.callsFeitas, 1, "a call aconteceu e não some porque o card andou");
  assert.equal(caio.wins, 1);
  assert.equal(caio.conversao, 100);
});

test("o modal 'como foi a call' e o arrastar do card contam igual", () => {
  const peloModal = lead({ closerId: "cl1", passos: [{ at: "2026-11-05T10:00:00.000Z", text: "Call fechada: ja queria entrar." }] });
  const arrastado = lead({ closerId: "cl2", passos: [{ at: "2026-11-05T10:00:00.000Z", text: "Movido de Call feita para WIN." }] });
  const r = calcularDesempenho(estado([peloModal, arrastado]), [], JANELA);
  assert.equal(r.closers.find((c) => c.id === "cl1")!.wins, 1);
  assert.equal(r.closers.find((c) => c.id === "cl2")!.wins, 1);
});

test("LOSS e FUP saem das frases do modal, nao de 'Movido'", () => {
  const perdido = lead({ closerId: "cl1", passos: [{ at: "2026-11-06T10:00:00.000Z", text: "Call perdida: sem verba." }] });
  const fup = lead({ closerId: "cl1", passos: [{ at: "2026-11-07T10:00:00.000Z", text: "Follow-up marcado para 20/11 as 10:00." }] });
  const r = calcularDesempenho(estado([perdido, fup]), [], JANELA);
  const caio = r.closers.find((c) => c.id === "cl1")!;
  assert.equal(caio.losses, 1);
  assert.equal(caio.fups, 1);
});

test("evento fora da janela nao entra", () => {
  const d = lead({ closerId: "cl1", passos: [{ at: "2026-10-28T10:00:00.000Z", text: "Call fechada: outubro." }] });
  const r = calcularDesempenho(estado([d]), [], JANELA);
  assert.equal(r.closers.length, 0, "ninguem aparece por um evento de outro mes");
});

/* NO-SHOW VIROU FATO, E NÃO MAIS SUBTRAÇÃO (08/12).
   Isto cobrava `callsRecebidas - callsFeitas`, e essa conta dizia que toda
   call sem resultado registrado era uma falta do lead — inclusive a que ainda
   ia acontecer. Hoje a fonte é o registro do botão No-show (`noShowDaCall`), e
   call `Agendada` que passou sem ninguém dizer nada não é no-show: é call sem
   resultado, que é outro problema e tem outro dono. */
test("no-show sai do REGISTRO, e call sem resultado nao conta como falta", () => {
  const d1 = lead({ id: "d1", closerId: "cl1" });
  const d2 = lead({ id: "d2", closerId: "cl1", passos: [{ at: "2026-11-12T15:00:00.000Z", text: "Reuniao realizada." }] });
  const st = estado([d1, d2], {
    meetings: [
      { id: "m1", title: "Call", dealId: "d1", ownerId: "cl1", start: "2026-11-10T15:00:00.000Z", duration: 30, notes: "", status: "Agendada", link: "" },
      { id: "m2", title: "Call", dealId: "d2", ownerId: "cl1", start: "2026-11-12T15:00:00.000Z", duration: 30, notes: "", status: "Realizada", link: "" },
    ],
  } as Partial<State>);
  const r = calcularDesempenho(st, [], JANELA);
  const caio = r.closers.find((c) => c.id === "cl1")!;
  assert.equal(caio.callsRecebidas, 2);
  assert.equal(caio.callsFeitas, 1);
  assert.equal(caio.noShow, 0, "ninguém marcou no-show: m1 é call sem resultado, não falta do lead");
  assert.equal(caio.taxaNoShow, 0);
});

test("a call marcada como No-show entra na contagem e na taxa", () => {
  const d1 = lead({ id: "d1", closerId: "cl1" });
  const d2 = lead({ id: "d2", closerId: "cl1", passos: [{ at: "2026-11-12T15:00:00.000Z", text: "Reuniao realizada." }] });
  const st = estado([d1, d2], {
    meetings: [
      { id: "m1", title: "Call", dealId: "d1", ownerId: "cl1", start: "2026-11-10T15:00:00.000Z", duration: 30, notes: "", status: "No-show", link: "" },
      { id: "m2", title: "Call", dealId: "d2", ownerId: "cl1", start: "2026-11-12T15:00:00.000Z", duration: 30, notes: "", status: "Realizada", link: "" },
    ],
  } as Partial<State>);
  const r = calcularDesempenho(st, [], JANELA);
  const caio = r.closers.find((c) => c.id === "cl1")!;
  assert.equal(caio.callsRecebidas, 2);
  assert.equal(caio.callsFeitas, 1);
  assert.equal(caio.noShow, 1);
  assert.equal(caio.taxaNoShow, 50, "uma falta em duas calls recebidas");
});

test("call feita sem agendamento na janela nao gera no-show", () => {
  const d = lead({ closerId: "cl1", passos: [{ at: "2026-11-03T10:00:00.000Z", text: "Reuniao realizada." }] });
  const r = calcularDesempenho(estado([d]), [], JANELA);
  assert.equal(r.closers.find((c) => c.id === "cl1")!.noShow, 0);
});

test("o closer so leva o liquido, e so do lead que ele ganhou", () => {
  const meu = lead({ id: "meu", closerId: "cl1", passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Call fechada: fechou." }] });
  const doOutro = lead({ id: "outro", closerId: "cl2", passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Call fechada: fechou." }] });
  const vendas = [
    { dealId: "meu", netCents: 480_000, paidAt: "2026-11-10T12:00:00.000Z" },
    { dealId: "outro", netCents: 120_000, paidAt: "2026-11-10T12:00:00.000Z" },
    // Venda de um lead que não existe no filtro: não credita ninguém.
    { dealId: "fantasma", netCents: 999_900, paidAt: "2026-11-10T12:00:00.000Z" },
  ];
  const r = calcularDesempenho(estado([meu, doOutro]), vendas, JANELA);
  assert.equal(r.closers.find((c) => c.id === "cl1")!.liquidoCents, 480_000);
  assert.equal(r.closers.find((c) => c.id === "cl2")!.liquidoCents, 120_000);
});

test("venda paga fora da janela nao entra no liquido", () => {
  const d = lead({ id: "d", closerId: "cl1", passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Call fechada: fechou." }] });
  const r = calcularDesempenho(estado([d]), [{ dealId: "d", netCents: 500_000, paidAt: "2026-12-02T12:00:00.000Z" }], JANELA);
  assert.equal(r.closers.find((c) => c.id === "cl1")!.liquidoCents, 0);
});

// ---------------------------------------------------------------------------
test("SDR: conversa, agendamento e comparecimento", () => {
  const a = lead({ id: "a", sdrId: "sd1", createdAt: "2026-11-02T09:00:00.000Z" });
  const b = lead({
    id: "b", sdrId: "sd1", createdAt: "2026-11-03T09:00:00.000Z",
    passos: [{ at: "2026-11-05T14:00:00.000Z", text: "Reuniao realizada." }],
  });
  const st = estado([a, b], {
    meetings: [
      { id: "m1", title: "Call", dealId: "b", ownerId: "cl1", start: "2026-11-05T14:00:00.000Z", createdAt: "2026-11-04T09:00:00.000Z", duration: 30, notes: "", status: "Realizada", link: "" },
    ],
  } as Partial<State>);
  const r = calcularDesempenho(st, [], JANELA);
  const ana = r.sdrs.find((s) => s.id === "sd1")!;
  assert.equal(ana.conversas, 2);
  assert.equal(ana.callsMarcadas, 1);
  assert.equal(ana.taxaAgendamento, 50, "1 marcada em 2 conversas");
  assert.equal(ana.callsFeitas, 1);
  assert.equal(ana.comparecimento, 100, "a unica call marcada aconteceu");
});

test("a call marcada conta no dia em que foi MARCADA, nao no dia da call", () => {
  const d = lead({ id: "d", sdrId: "sd1", createdAt: "2026-11-20T09:00:00.000Z" });
  const st = estado([d], {
    meetings: [
      // Marcada em novembro, para acontecer em dezembro.
      { id: "m1", title: "Call", dealId: "d", ownerId: "cl1", start: "2026-12-04T14:00:00.000Z", createdAt: "2026-11-28T09:00:00.000Z", duration: 30, notes: "", status: "Agendada", link: "" },
    ],
  } as Partial<State>);
  const r = calcularDesempenho(st, [], JANELA);
  assert.equal(r.sdrs.find((s) => s.id === "sd1")!.callsMarcadas, 1, "o trabalho do SDR foi em novembro");
  assert.equal(r.closers.length, 0, "e a agenda do closer so e dele em dezembro");
});

test("card na lixeira mantem o que ja tinha feito", () => {
  const d = lead({
    closerId: "cl1", deletedAt: "2026-11-15T10:00:00.000Z",
    passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Movido de Call agendada para Call feita." }],
  });
  const r = calcularDesempenho(estado([d]), [], JANELA);
  assert.equal(r.closers.find((c) => c.id === "cl1")!.callsFeitas, 1);
});

test("lead que nasce de compra nao vira WIN de ninguem", () => {
  const d = lead({ stage: "won", closerId: "", passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Oportunidade criada." }] });
  const r = calcularDesempenho(estado([d]), [], JANELA);
  assert.equal(r.closers.length, 0, "sem call e sem closer, nao e merito de ninguem");
});

test("o filtro de operacao separa as equipes", () => {
  const aqui = lead({ closerId: "cl1", project: "Mentoria", passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Call fechada: ok." }] });
  const la = lead({ closerId: "cl1", project: "Outra", passos: [{ at: "2026-11-11T10:00:00.000Z", text: "Call fechada: ok." }] });
  const r = calcularDesempenho(estado([aqui, la]), [], { ...JANELA, operacao: "Mentoria" });
  assert.equal(r.closers.find((c) => c.id === "cl1")!.wins, 1);
});

test("o detalhe lista os leads de cada numero, para conferir na mao", () => {
  const d = lead({ id: "d", closerId: "cl1", passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Call fechada: ok." }] });
  const r = calcularDesempenho(estado([d]), [], JANELA);
  const lista = r.detalhe["closer:cl1:wins"];
  assert.equal(lista.length, 1);
  assert.equal(lista[0].dealId, "d");
  assert.equal(lista[0].contato, "Fulano de Tal");
});

test("o ranking poe quem converte mais na frente", () => {
  const bom = lead({ closerId: "cl1", passos: [
    { at: "2026-11-04T10:00:00.000Z", text: "Reuniao realizada." },
    { at: "2026-11-04T11:00:00.000Z", text: "Call fechada: ok." },
  ] });
  const fraco1 = lead({ closerId: "cl2", passos: [
    { at: "2026-11-04T10:00:00.000Z", text: "Reuniao realizada." },
    { at: "2026-11-04T11:00:00.000Z", text: "Call perdida: preco." },
  ] });
  const fraco2 = lead({ closerId: "cl2", passos: [
    { at: "2026-11-05T10:00:00.000Z", text: "Reuniao realizada." },
    { at: "2026-11-05T11:00:00.000Z", text: "Call perdida: preco." },
  ] });
  const r = calcularDesempenho(estado([bom, fraco1, fraco2]), [], JANELA);
  assert.equal(r.closers[0].id, "cl1");
  assert.equal(r.closers[0].conversao, 100);
  assert.equal(r.closers[1].conversao, 0);
});

test("frase de movimento que o CRM nao escreve aparece em naoReconhecidas", () => {
  const d = lead({ closerId: "cl1", passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Movido de Call feita para Coluna Inventada." }] });
  const r = calcularDesempenho(estado([d]), [], JANELA);
  assert.equal(r.naoReconhecidas.length, 1, "some calada e a conta erra sem ninguem ver");
});

test("a automacao que empurra para FUP tambem conta", () => {
  const d = lead({ closerId: "cl1", passos: [{ at: "2026-11-10T10:00:00.000Z", text: "Sem resposta 24h: movido de Em conversa para FUP." }] });
  const r = calcularDesempenho(estado([d]), [], JANELA);
  assert.equal(r.closers.find((c) => c.id === "cl1")!.fups, 1);
});

test("passagens le o historico do mais antigo para o mais novo", () => {
  const d = lead({ passos: [
    { at: "2026-11-01T10:00:00.000Z", text: "Call agendada para 03/11 as 10:00." },
    { at: "2026-11-03T10:00:00.000Z", text: "Reuniao realizada." },
    { at: "2026-11-03T11:00:00.000Z", text: "Call fechada: ok." },
  ] });
  assert.deepEqual(passagens(d).map((p) => p.stage), ["scheduled", "callDone", "won"]);
});
