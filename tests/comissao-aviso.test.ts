// O aviso de venda, pessoa por pessoa.
//
// O que se cobra aqui é a promessa que o recurso faz: **cada um vê o próprio
// valor e nunca o de outro.** Os textos são montados no servidor — o aparelho
// recebe um corpo cifrado só para ele e não calcula nada —, então é aqui que a
// garantia pode ser verificada de verdade.
//
// O ticket é o de verdade da operação, R$ 4.304,28 de caixa, para o número
// bater com a tela de Desempenho e com a calculadora do dono.
import test from "node:test";
import assert from "node:assert/strict";
import { avisosDaVenda, textoDaComissao, SEM_FATIA } from "../lib/comissao-texto";
import { emptyState } from "../lib/crm";
import type { Deal, Member, State } from "../lib/crm";

const CAIXA = 430_428;
const DONO = "dono";

/* O dinheiro escrito como o código escreve, e não como se digita.
   `toLocaleString("pt-BR")` separa o "R$" do número com ESPAÇO NÃO QUEBRÁVEL
   (U+00A0). Compará-lo com um literal que tem espaço comum falha num diff que
   parece idêntico na tela — e foi assim que este arquivo quebrou na primeira
   rodada. */
const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const pessoa = (id: string, nome: string, funcao: "SDR" | "Closer", extra: Partial<Member> = {}): Member => ({
  id, name: nome, email: `${id}@equipe.com`, role: funcao, funcao,
  active: true, allLeads: false, finance: false, export: false, projects: ["Mentoria AdsBorba"],
  ...extra,
});

const caio = () => pessoa("caio", "Closer Sênior", "Closer", { senior: true });
const kaio = () => pessoa("kaio", "SDR Sênior", "SDR", { senior: true });

function cenario(membros: Member[], card?: { id: string; sdrId?: string; closerId?: string }): State {
  const s = emptyState({ userId: DONO, displayName: "Dono", email: "gui@equipe.com" }) as State;
  // O dono precisa ter e-mail no documento: é por ele que o aviso o encontra.
  const dono = s.members.find((m) => m.id === DONO);
  if (dono) dono.email = "gui@equipe.com";
  s.members.push(...membros);
  if (card) {
    s.contacts.push({ id: `c-${card.id}`, project: "Mentoria AdsBorba", name: "Lead", company: "", email: "", phone: "", instagram: "" });
    s.deals.push({
      ...({} as Deal), id: card.id, contactId: `c-${card.id}`, project: "Mentoria AdsBorba",
      stage: "won" as const, sdrId: card.sdrId ?? "", closerId: card.closerId ?? "", value: CAIXA, history: [],
    });
  }
  return s;
}

const venda = (dealId: string | null) => ({
  saleId: "s-1", operacaoCents: CAIXA, produto: "Mentoria LTA 8.0", dealId,
});

/* As bandeiras do titulo, escritas por ponto de codigo: coladas como emoji
   elas viram dois caracteres invisiveis que ninguem confere num diff. */
const BR = "\u{1F1E7}\u{1F1F7}";
const EUA = "\u{1F1FA}\u{1F1F8}";

/** Os avisos indexados por e-mail, que é como o push os endereça. */
const porEmail = (state: State, dealId: string | null) =>
  Object.fromEntries(avisosDaVenda(state, venda(dealId)).map((a) => [a.email, a]));

// ---------------------------------------------------------------------------
test("o dono vê o valor da venda e a parte dele", () => {
  const avisos = porEmail(cenario([caio(), kaio()]), null);
  const gui = avisos["gui@equipe.com"];
  assert.equal(gui.papel, "Dono");
  assert.equal(gui.centavos, 215_214);
  assert.equal(gui.titulo, `Venda aprovada! | Mentoria LTA 8.0 ${BR}`);
  assert.equal(gui.texto, `${reais(CAIXA)} · Sua parte: ${reais(215_214)}`);
});

test("o corpo do aviso é UMA linha, para nenhum papel", () => {
  const state = cenario([caio(), kaio(), pessoa("joao", "SDR Dois", "SDR"), pessoa("felipe", "Closer Um", "Closer")],
    { id: "d1", sdrId: "joao" });
  for (const a of avisosDaVenda(state, venda("d1"))) {
    assert.ok(!a.texto.includes("\n"), `o aviso de ${a.nome} tem quebra de linha no corpo`);
    assert.ok(!a.titulo.includes("\n"), `o aviso de ${a.nome} tem quebra de linha no título`);
  }
});

test("a bandeira do título segue a moeda da venda", () => {
  const state = cenario([caio(), kaio()]);
  const emReal = avisosDaVenda(state, venda(null))[0];
  assert.ok(emReal.titulo.endsWith(BR), "venda em real tem de levar a bandeira do Brasil");
  const emDolar = avisosDaVenda(state, { ...venda(null), moedaOriginal: "USD" })[0];
  assert.ok(emDolar.titulo.endsWith(EUA), "venda em dólar tem de levar a bandeira dos EUA");
});

test("venda sem card reparte entre o dono e os sêniores, e fecha o caixa", () => {
  // É o caso de TODA venda no instante em que ela entra: o pipeline é manual,
  // e o card só é amarrado quando o closer marca WIN na mão.
  const avisos = porEmail(cenario([caio(), kaio()]), null);
  const soma = Object.values(avisos).reduce((n, a) => n + a.centavos, 0);
  assert.equal(soma, CAIXA, "a soma dos avisos tem de ser o caixa exato");
  assert.equal(avisos["caio@equipe.com"].centavos, 107_607);
  assert.equal(avisos["kaio@equipe.com"].centavos, 107_607);
});

/* O VALOR da venda passou a aparecer para todo mundo em 02/12, a pedido dele:
   o faturamento já é público no CRM desde 20/11. O que continua fechado, e é o
   que este teste cobra, é a COMISSÃO de cada um. */
test("o SDR e o closer veem o valor da venda e só a comissão DELES", () => {
  const state = cenario([caio(), kaio(), pessoa("joao", "SDR Dois", "SDR"), pessoa("mateus", "Closer Dois", "Closer")],
    { id: "d1", sdrId: "joao", closerId: "mateus" });
  const avisos = porEmail(state, "d1");

  const joao = avisos["joao@equipe.com"];
  assert.equal(joao.papel, "SDR");
  assert.equal(joao.centavos, 21_521);
  assert.equal(joao.titulo, `Venda aprovada! | Mentoria LTA 8.0 ${BR}`);
  assert.equal(joao.texto, `${reais(CAIXA)} · Comissão: ${reais(21_521)}`);

  const mateus = avisos["mateus@equipe.com"];
  assert.equal(mateus.centavos, 43_043);
  assert.equal(mateus.texto, `${reais(CAIXA)} · Comissão: ${reais(43_043)}`);

  // A comissão do OUTRO é que não pode aparecer.
  assert.ok(!joao.texto.includes(reais(43_043)), "a comissão do closer vazou para o SDR");
  assert.ok(!mateus.texto.includes(reais(21_521)), "a comissão do SDR vazou para o closer");
});

test("ninguém vê o valor de ninguém", () => {
  const state = cenario([caio(), kaio(), pessoa("joao", "SDR Dois", "SDR"), pessoa("mateus", "Closer Dois", "Closer")],
    { id: "d1", sdrId: "joao", closerId: "mateus" });
  const avisos = avisosDaVenda(state, venda("d1"));

  for (const a of avisos) {
    const outros = avisos.filter((x) => x.email !== a.email && x.centavos > 0);
    for (const outro of outros) {
      const dele = reais(outro.centavos);
      // O valor do colega só não aparece quando é por acaso igual ao próprio.
      if (outro.centavos === a.centavos) continue;
      assert.ok(
        !`${a.titulo} ${a.texto}`.includes(dele),
        `o aviso de ${a.nome} mostra ${dele}, que é de ${outro.nome}`,
      );
    }
  }
});

test("quem não participou vê o valor da venda, e comissão de ninguém", () => {
  const state = cenario([caio(), kaio(), pessoa("joao", "SDR Dois", "SDR"), pessoa("felipe", "Closer Um", "Closer")],
    { id: "d1", sdrId: "joao" });
  const avisos = porEmail(state, "d1");
  const felipe = avisos["felipe@equipe.com"];
  assert.equal(felipe.papel, SEM_FATIA);
  assert.equal(felipe.centavos, 0);
  assert.equal(felipe.titulo, `Venda aprovada! | Mentoria LTA 8.0 ${BR}`);
  assert.equal(felipe.texto, reais(CAIXA));
  // Só o valor: nada de "sua parte" nem "comissão" para quem não entrou.
  assert.ok(!/parte|comiss/i.test(felipe.texto), "quem não participou recebeu comissão no texto");
  for (const outro of Object.values(avisos)) {
    if (!outro.centavos) continue;
    assert.ok(!felipe.texto.includes(reais(outro.centavos)), `vazou a comissão de ${outro.nome}`);
  }
});

test("o sênior vê como o dono: a venda e a parte dele", () => {
  const state = cenario([caio(), kaio(), pessoa("joao", "SDR Dois", "SDR")], { id: "d1", sdrId: "joao" });
  const caioAviso = porEmail(state, "d1")["caio@equipe.com"];
  assert.equal(caioAviso.papel, "Sênior");
  assert.equal(caioAviso.titulo, `Venda aprovada! | Mentoria LTA 8.0 ${BR}`);
  assert.equal(caioAviso.texto, `${reais(CAIXA)} · Sua parte: ${reais(caioAviso.centavos)}`);
});

test("a mesma pessoa em dois papéis recebe UM aviso, com a soma", () => {
  const state = cenario([caio(), kaio(), pessoa("joao", "SDR Dois", "SDR")],
    { id: "d1", sdrId: "joao", closerId: "joao" });
  const avisos = avisosDaVenda(state, venda("d1"));
  const dele = avisos.filter((a) => a.email === "joao@equipe.com");
  assert.equal(dele.length, 1, "dois avisos para a mesma pessoa");
  // 5% de SDR mais 10% de closer, somados num aviso só.
  assert.equal(dele[0].centavos, 21_521 + 43_043);
});

test("a soma dos avisos continua sendo o caixa, com SDR e closer na jogada", () => {
  const state = cenario([caio(), kaio(), pessoa("joao", "SDR Dois", "SDR"), pessoa("mateus", "Closer Dois", "Closer")],
    { id: "d1", sdrId: "joao", closerId: "mateus" });
  const soma = avisosDaVenda(state, venda("d1")).reduce((n, a) => n + a.centavos, 0);
  assert.equal(soma, CAIXA);
});

test("quem está inativo ou sem e-mail não entra na lista", () => {
  const state = cenario([
    caio(), kaio(),
    pessoa("fora", "Saiu da equipe", "SDR", { active: false }),
    pessoa("semmail", "Sem e-mail", "Closer", { email: "" }),
  ]);
  const emails = avisosDaVenda(state, venda(null)).map((a) => a.email);
  assert.ok(!emails.includes("fora@equipe.com"));
  assert.ok(!emails.includes(""));
});

test("o texto é o mesmo no push e na tela, porque é a mesma função", () => {
  // A rota /api/vendas/recentes monta o card do canto com `textoDaComissao`,
  // a partir da linha gravada em `sale_commissions`. Se o aviso e o card
  // divergirem, é aqui que aparece.
  const state = cenario([caio(), kaio(), pessoa("joao", "SDR Dois", "SDR")], { id: "d1", sdrId: "joao" });
  const joao = porEmail(state, "d1")["joao@equipe.com"];
  const naTela = textoDaComissao(joao.papel, joao.centavos, { operacaoCents: CAIXA, produto: "Mentoria LTA 8.0" });
  assert.deepEqual({ titulo: joao.titulo, texto: joao.texto }, naTela);
});
