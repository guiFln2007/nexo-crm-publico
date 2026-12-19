// A divisão de cada venda, caso por caso.
//
// A regra de 28/11: o dono leva 50% de toda venda, os outros 50% são da
// equipe, deles sai o papel de quem é COMUM (SDR 5%, closer 10%) e o que
// sobrar é dividido igualmente entre os sêniores — participando ou não.
//
// Todo caso cobra a mesma coisa no fim: **a soma das fatias é o caixa exato**.
// É a promessa da tela, e é o que um percentual em cima de centavo não entrega
// sozinho.
//
// O ticket é o de verdade da operação, R$ 4.304,28 de caixa, para o número
// bater com o que o dono confere na calculadora.
import test from "node:test";
import assert from "node:assert/strict";
import { calcularComissoes, configDe, PADRAO, senioresDe } from "../lib/comissao";
import type { Comissoes } from "../lib/comissao";
import { emptyState } from "../lib/crm";
import type { Deal, Member, State } from "../lib/crm";

/** O caixa da operação de uma mentoria: net + partner, em centavos. */
const CAIXA = 430_428;
const PAGO = "2026-11-20T14:00:00.000Z";
const DONO = "dono";

const pessoa = (id: string, nome: string, funcao: "SDR" | "Closer", extra: Partial<Member> = {}): Member => ({
  id, name: nome, email: `${id}@equipe.com`, role: funcao, funcao,
  active: true, allLeads: false, finance: false, export: false, projects: ["Mentoria AdsBorba"],
  ...extra,
});

/** Os dois sêniores de verdade da operação. */
const caio = () => pessoa("caio", "Closer Sênior", "Closer", { senior: true });
const kaio = () => pessoa("kaio", "SDR Sênior", "SDR", { senior: true });

function cenario(membros: Member[], cards: { id: string; sdrId?: string; closerId?: string }[]): State {
  const s = emptyState({ userId: DONO, displayName: "Dono", email: "gui@x.com" }) as State;
  s.members.push(...membros);
  s.contacts.push(...cards.map((c) => ({ id: `c-${c.id}`, project: "Mentoria AdsBorba", name: `Lead ${c.id}`, company: "", email: "", phone: "", instagram: "" })));
  s.deals.push(...cards.map((c) => ({
    ...({} as Deal), id: c.id, contactId: `c-${c.id}`, project: "Mentoria AdsBorba",
    stage: "won" as const, sdrId: c.sdrId ?? "", closerId: c.closerId ?? "", value: CAIXA, history: [],
  })));
  return s;
}

/** O cenário completo: os dois sêniores mais quem o caso pedir. */
const comSeniores = (extras: Member[], cards: { id: string; sdrId?: string; closerId?: string }[]) =>
  cenario([caio(), kaio(), ...extras], cards);

const venda = (dealId: string, cents = CAIXA) => ({
  saleId: `s-${dealId}`, dealId, paidAt: PAGO, operacaoCents: cents,
  produto: "Mentoria AdsBorba", plataforma: "TMB",
});

/** Quanto cada um levou na primeira (e única) venda do cenário. */
function fatias(r: Comissoes) {
  const mapa: Record<string, number> = {};
  for (const f of r.rateios[0].fatias) mapa[`${f.pessoaId}:${f.papel}`] = f.centavos;
  return mapa;
}

/** A regra que todo caso tem de respeitar. */
function fechaNoCaixa(r: Comissoes, caixa = CAIXA) {
  const soma = r.rateios[0].fatias.reduce((n, f) => n + f.centavos, 0);
  assert.equal(soma, caixa, `a soma das fatias (${soma}) tem de ser o caixa (${caixa})`);
  assert.equal(r.rateios[0].fechaCem, true);
}

/* ------------------------------------------------------- os casos do dono */

test("o dono leva 50% de toda venda, sempre", () => {
  const r = calcularComissoes(comSeniores([], [{ id: "d1" }]), [venda("d1")]);
  assert.equal(fatias(r)[`${DONO}:Dono`], 215_214); // 50% de 4.304,28
  fechaNoCaixa(r);
});

test("caso 1: SDR comum + closer comum — 5% e 10%, cada sênior 17,5%", () => {
  const s = comSeniores(
    [pessoa("sdr1", "SDR Um", "SDR"), pessoa("cl1", "Closer Um", "Closer")],
    [{ id: "d1", sdrId: "sdr1", closerId: "cl1" }],
  );
  const r = calcularComissoes(s, [venda("d1")]);
  const f = fatias(r);

  assert.equal(f[`${DONO}:Dono`], 215_214);   // 50%
  assert.equal(f["sdr1:SDR"], 21_521);        // 5%  = 215,21
  assert.equal(f["cl1:Closer"], 43_043);      // 10% = 430,43
  assert.equal(f["caio:Sênior"], 75_325);     // 17,5% = 753,25
  assert.equal(f["kaio:Sênior"], 75_325);
  fechaNoCaixa(r);
  // O percentual que a tela mostra para o sênior.
  assert.equal(r.rateios[0].fatias.find((x) => x.papel === "Sênior")!.percent, 17.5);
});

test("caso 2: só closer comum — 10%, cada sênior 20%", () => {
  const s = comSeniores([pessoa("cl1", "Closer Um", "Closer")], [{ id: "d1", closerId: "cl1" }]);
  const r = calcularComissoes(s, [venda("d1")]);
  const f = fatias(r);

  assert.equal(f["cl1:Closer"], 43_043);
  assert.equal(f["caio:Sênior"] + f["kaio:Sênior"], 172_171); // os 40% que sobraram
  // 20% de 4.304,28 é 860,856: o centavo da divisão vai para o primeiro da ordem.
  assert.equal(f["caio:Sênior"], 86_086);
  assert.equal(f["kaio:Sênior"], 86_085);
  fechaNoCaixa(r);
  assert.equal(r.rateios[0].fatias.find((x) => x.papel === "Sênior")!.percent, 20);
});

test("caso 2b: SDR é sênior e o closer é comum — o sênior não recebe pelo papel", () => {
  const s = comSeniores([pessoa("cl1", "Closer Dois", "Closer")], [{ id: "d1", sdrId: "kaio", closerId: "cl1" }]);
  const r = calcularComissoes(s, [venda("d1")]);
  const f = fatias(r);

  assert.equal(f["kaio:SDR"], undefined, "sênior não ganha os 5% de SDR");
  assert.equal(f["cl1:Closer"], 43_043);
  assert.equal(f["caio:Sênior"], 86_086);
  assert.equal(f["kaio:Sênior"], 86_085);
  fechaNoCaixa(r);
});

test("caso 3: SDR comum e o closer é o Closer Sênior — 5%, cada sênior 22,5%", () => {
  const s = comSeniores([pessoa("sdr1", "SDR Um", "SDR")], [{ id: "d1", sdrId: "sdr1", closerId: "caio" }]);
  const r = calcularComissoes(s, [venda("d1")]);
  const f = fatias(r);

  assert.equal(f["sdr1:SDR"], 21_521);
  assert.equal(f["caio:Closer"], undefined, "o Caio fechou, mas é sênior: não leva os 10%");
  assert.equal(f["caio:Sênior"], 96_847);  // 22,5% de 4.304,28 = 968,46; o centavo da divisão vem para cá
  assert.equal(f["kaio:Sênior"], 96_846);
  fechaNoCaixa(r);
  assert.equal(r.rateios[0].fatias.find((x) => x.papel === "Sênior")!.percent, 22.5);
});

test("caso 4: venda só dos sêniores — cada um 25%", () => {
  const s = comSeniores([], [{ id: "d1", sdrId: "kaio", closerId: "caio" }]);
  const r = calcularComissoes(s, [venda("d1")]);
  const f = fatias(r);

  assert.equal(f[`${DONO}:Dono`], 215_214);
  assert.equal(f["caio:Sênior"], 107_607); // 25% = 1.076,07
  assert.equal(f["kaio:Sênior"], 107_607);
  fechaNoCaixa(r);
  assert.equal(r.rateios[0].fatias.find((x) => x.papel === "Sênior")!.percent, 25);
});

test("caso 5: a mesma pessoa comum nos dois papéis leva os dois percentuais", () => {
  const s = comSeniores([pessoa("p1", "Faz Tudo", "Closer")], [{ id: "d1", sdrId: "p1", closerId: "p1" }]);
  const r = calcularComissoes(s, [venda("d1")]);
  const f = fatias(r);

  assert.equal(f["p1:SDR"], 21_521);
  assert.equal(f["p1:Closer"], 43_043);
  assert.equal(f["caio:Sênior"], 75_325);
  assert.equal(f["kaio:Sênior"], 75_325);
  fechaNoCaixa(r);
  // E conta como UMA venda no total da pessoa, não duas.
  assert.equal(r.porPessoa.find((x) => x.pessoaId === "p1")!.vendas, 1);
  assert.equal(r.porPessoa.find((x) => x.pessoaId === "p1")!.comissaoCents, 64_564);
});

test("venda sem SDR e sem closer: o dono e os sêniores repartem tudo", () => {
  const r = calcularComissoes(comSeniores([], [{ id: "d1" }]), [venda("d1")]);
  const f = fatias(r);
  assert.equal(f["caio:Sênior"], 107_607);
  assert.equal(f["kaio:Sênior"], 107_607);
  fechaNoCaixa(r);
});

/* ------------------------------------------------------------ o centavo */

test("a soma fecha o caixa exato em qualquer valor, inclusive os que não dividem", () => {
  /* Valores escolhidos para dar quebra feia em 5%, 10%, 50% e na divisão por
     dois: é aqui que um arredondamento a mais some com um centavo. */
  for (const caixa of [1, 3, 7, 99, 101, 333_333, 430_428, 576_561, 999_999]) {
    const s = comSeniores(
      [pessoa("sdr1", "SDR Um", "SDR"), pessoa("cl1", "Closer Um", "Closer")],
      [{ id: "d1", sdrId: "sdr1", closerId: "cl1" }],
    );
    const r = calcularComissoes(s, [venda("d1", caixa)]);
    const soma = r.rateios[0].fatias.reduce((n, f) => n + f.centavos, 0);
    assert.equal(soma, caixa, `caixa ${caixa}: a soma deu ${soma}`);
    assert.equal(r.rateios[0].fechaCem, true);
  }
});

test("o centavo que sobra da divisão vai para o primeiro sênior em ordem alfabética", () => {
  const s = comSeniores([], [{ id: "d1" }]);
  const r = calcularComissoes(s, [venda("d1", 101)]); // dono 51, sobra 50, 25 e 25
  const f = fatias(r);
  assert.equal(f[`${DONO}:Dono`], 51);
  assert.equal(f["caio:Sênior"], 25);
  assert.equal(f["kaio:Sênior"], 25);
  const r2 = calcularComissoes(s, [venda("d1", 103)]); // dono 52, sobra 51, 26 e 25
  const f2 = fatias(r2);
  assert.equal(f2["caio:Sênior"], 26, "Closer Sênior vem antes de SDR Sênior");
  assert.equal(f2["kaio:Sênior"], 25);
  fechaNoCaixa(r2, 103);
});

/* ------------------------------------------------------- o que não fecha */

test("sem sênior cadastrado, a sobra não some: a venda sai com aviso", () => {
  const s = cenario([pessoa("cl1", "Closer Um", "Closer")], [{ id: "d1", closerId: "cl1" }]);
  const r = calcularComissoes(s, [venda("d1")]);
  assert.equal(r.rateios[0].fechaCem, false);
  assert.match(r.rateios[0].aviso!, /nenhum sênior cadastrado/);
  assert.equal(r.avisos.length, 1);
});

test("o dono que também é closer do card não recebe duas vezes", () => {
  const s = comSeniores([], [{ id: "d1", closerId: DONO }]);
  const r = calcularComissoes(s, [venda("d1")]);
  const f = fatias(r);
  assert.equal(f[`${DONO}:Closer`], undefined);
  assert.equal(f[`${DONO}:Dono`], 215_214);
  assert.match(r.rateios[0].aviso!, /é o dono e não recebe também pelo papel/);
  // E os 10% que ele não levou engordam a parte dos sêniores.
  assert.equal(f["caio:Sênior"], 107_607);
  fechaNoCaixa(r);
});

test("card que aponta para quem saiu da equipe avisa, e a sobra vai para os sêniores", () => {
  const s = comSeniores([], [{ id: "d1", sdrId: "sumiu", closerId: "caio" }]);
  const r = calcularComissoes(s, [venda("d1")]);
  assert.match(r.rateios[0].aviso!, /não está mais na equipe/);
  fechaNoCaixa(r);
});

test("venda de card fora da operação filtrada não é repartida, e aparece no aviso", () => {
  const s = comSeniores([], [{ id: "d1" }]);
  const r = calcularComissoes(s, [venda("d1"), venda("fantasma")]);
  const fora = r.rateios.find((x) => x.dealId === "fantasma")!;
  assert.deepEqual(fora.fatias, []);
  assert.equal(fora.fechaCem, false);
  assert.match(fora.aviso!, /não está na operação filtrada/);
});

/* ------------------------------------------------------------ o combinado */

test("o combinado sai de state.divisao, e o padrão vale onde o dono não definiu", () => {
  const s = comSeniores([], [{ id: "d1" }]);
  assert.deepEqual(configDe(s), PADRAO);

  s.divisao = { donoPercent: 40, sdrPercent: 8, closerPercent: 12, socios: [], rodizio: null, atualizadoEm: null };
  assert.deepEqual(configDe(s), { donoPercent: 40, sdrPercent: 8, closerPercent: 12 });

  const r = calcularComissoes(s, [venda("d1")]);
  assert.equal(fatias(r)[`${DONO}:Dono`], 172_171); // 40%
  // Sobram 60% para dois sêniores: 30% cada.
  assert.equal(r.rateios[0].fatias.find((x) => x.papel === "Sênior")!.percent, 30);
  fechaNoCaixa(r);
});

test("os sêniores saem da marca na ficha, em ordem alfabética, e só os ativos", () => {
  const s = comSeniores([pessoa("ex", "Ex Senior", "Closer", { senior: true, active: false })], [{ id: "d1" }]);
  assert.deepEqual(senioresDe(s).map((m) => m.name), ["Closer Sênior", "SDR Sênior"]);
});

/* ------------------------------------- a comissão não herda o reset de métrica */

test("o reset das métricas zera a contagem, e NÃO zera a comissão", () => {
  /* O reset corta o card criado antes do início da operação. Em produção isso
     zerava as 15 vendas de novembro amarradas a lead. Quem paga comissão não
     pode depender de um corte feito para esconder call de teste. */
  const s = comSeniores([], [{ id: "antigo", closerId: "caio" }]);
  s.deals[0].createdAt = "2026-10-01T00:00:00.000Z";
  s.reset = { em: "2026-11-26T02:45:00.000Z", cards: [], calls: [], tasks: [], followups: [] };

  const r = calcularComissoes(s, [venda("antigo")]);
  assert.equal(r.rateios[0].fatias.length, 3);
  fechaNoCaixa(r);
});

/* ------------------------------------------------------------- os totais */

test("o total por pessoa soma várias vendas, e o distribuído é o caixa inteiro", () => {
  const s = comSeniores(
    [pessoa("sdr1", "SDR Um", "SDR"), pessoa("cl1", "Closer Um", "Closer")],
    [{ id: "d1", sdrId: "sdr1", closerId: "cl1" }, { id: "d2", closerId: "cl1" }],
  );
  const r = calcularComissoes(s, [venda("d1"), venda("d2")]);

  assert.equal(r.totalCaixaCents, CAIXA * 2);
  assert.equal(r.totalDistribuidoCents, CAIXA * 2, "nada se perde entre as duas vendas");
  assert.equal(r.porPessoa.find((x) => x.pessoaId === DONO)!.comissaoCents, 215_214 * 2);
  assert.equal(r.porPessoa.find((x) => x.pessoaId === "cl1")!.comissaoCents, 43_043 * 2);
  assert.equal(r.porPessoa.find((x) => x.pessoaId === "sdr1")!.vendas, 1, "o SDR só entrou numa");
  // O dono é o maior, então abre a lista.
  assert.equal(r.porPessoa[0].pessoaId, DONO);
  assert.equal(r.porPessoa[0].dono, true);
});
