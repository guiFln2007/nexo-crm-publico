// Zera o contador da operação: a equipe começa a contar de hoje.
//
// O CRM foi testado por três semanas antes de a equipe entrar. O que sobrou
// disso é lead de mentira, call de teste e tarefa que ninguém fez — e closer
// que abre o painel e vê "3 calls" que não aconteceram para de acreditar no
// painel.
//
// O que ENTRA no arquivo: card com atribuição de SDR ou closer (foi alguém da
// equipe que mexeu, logo é teste), e as calls, tarefas e follow-ups pendurados
// nele.
//
// O que NUNCA entra:
//   - card com venda ativa (é dinheiro que entrou, e a Visão geral conta por
//     ele). O comando no servidor recusa, além deste filtro aqui;
//   - os cards que nasceram de COMPRA — eles não têm SDR nem closer, são os
//     109 WIN que vieram da Cakto e da TMB, e é por eles que o faturamento do
//     mês aparece.
//
// Nada é apagado: a lista fica em `state.reset`, e `--desfazer` devolve tudo.
//
//   node scripts/reset-metricas.mjs              ensaio: lista e não grava
//   node scripts/reset-metricas.mjs --aplicar
//   node scripts/reset-metricas.mjs --desfazer
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const APLICAR = process.argv.includes("--aplicar");
const DESFAZER = process.argv.includes("--desfazer");

await comContasDeAuditoria(async (vars) => {
  const entrar = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email: vars.AUDIT_DONO_EMAIL, password: vars.AUDIT_DONO_SENHA }),
  });
  if (!entrar.ok) throw new Error(`login falhou: ${entrar.status}`);
  const cookie = (entrar.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");

  const ler = async () => {
    const r = await fetch(`${BASE}/api/crm`, { headers: { cookie } });
    if (!r.ok) throw new Error(`leitura falhou: ${r.status}`);
    return r.json();
  };
  const mandar = async (type, payload, revision) => {
    const r = await fetch(`${BASE}/api/crm`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify({ type, payload, revision }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `falhou: ${r.status}`);
    return j;
  };

  const { state, revision } = await ler();

  if (DESFAZER) {
    const j = await mandar("reset.desfazer", {}, revision);
    console.log(`reset desfeito. ${j.state.deals.length} cards na tela agora.`);
    return;
  }

  /* As contas de auditoria deste próprio script são criadas segundos antes e
     apagadas no fim — o que elas tiverem criado não existe mais quando a lista
     for lida pela tela. Mesmo assim ficam de fora por nome, para não entrarem
     na contagem que eu vou mostrar. */
  const deAuditoria = new Set(state.members.filter((m) => /auditoria/i.test(m.name) || /@nexo\.local$/i.test(m.email || "")).map((m) => m.id));
  const comVendaAtiva = new Set((state.sales || []).filter((v) => v.status === "Ativa" && v.dealId).map((v) => v.dealId));

  const nome = (d) => state.contacts.find((c) => c.id === d.contactId)?.name || "sem nome";
  const quem = (id) => state.members.find((m) => m.id === id)?.name || "—";

  const cards = state.deals.filter((d) =>
    (d.sdrId || d.closerId)
    && !comVendaAtiva.has(d.id)
    && !deAuditoria.has(d.ownerId));
  const ids = new Set(cards.map((d) => d.id));
  const calls = (state.meetings || []).filter((m) => ids.has(m.dealId));
  const tasks = (state.tasks || []).filter((t) => !t.dealId || ids.has(t.dealId));
  const followups = (state.followups || []).filter((f) => !f.dealId || ids.has(f.dealId));

  console.log(`\nVAI ARQUIVAR\n${cards.length} card(s):`);
  for (const d of cards) console.log(`  ${nome(d)} · ${d.stage} · SDR ${quem(d.sdrId)} / closer ${quem(d.closerId)} · criado ${String(d.createdAt).slice(0, 10)}`);
  console.log(`${calls.length} call(s):`);
  for (const m of calls) console.log(`  ${m.title || "call"} · ${String(m.start).slice(0, 16).replace("T", " ")} · ${quem(m.ownerId)} · ${m.status}`);
  console.log(`${tasks.length} tarefa(s):`);
  for (const t of tasks) console.log(`  ${t.title} · ${quem(t.ownerId)} · ${t.done ? "feita" : "aberta"}`);
  console.log(`${followups.length} follow-up(s):`);
  for (const f of followups) console.log(`  ${f.name} · ${f.status} · ${quem(f.ownerId)}`);

  console.log(`\nFICA COMO ESTÁ\n  ${state.deals.length - cards.length} card(s) (os que nasceram de compra, sem SDR nem closer)`);
  console.log(`  ${(state.sales || []).filter((v) => v.status === "Ativa").length} venda(s) ativa(s) no documento — nenhuma é tocada`);

  if (!APLICAR) { console.log("\nEnsaio. Rode com --aplicar."); return; }

  const em = new Date().toISOString();
  const j = await mandar("reset.metricas", {
    em, cards: cards.map((d) => d.id), calls: calls.map((m) => m.id),
    tasks: tasks.map((t) => t.id), followups: followups.map((f) => f.id),
  }, revision);
  console.log(`\nAplicado. Início da operação: ${new Date(em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} (Brasília).`);
  console.log(`Na tela agora: ${j.state.deals.length} card(s), ${j.state.meetings.length} call(s), ${j.state.tasks.length} tarefa(s).`);
  console.log("Para voltar: node scripts/reset-metricas.mjs --desfazer");
});
