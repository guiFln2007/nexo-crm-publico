// O corte de 14/12 e a saída do Felipe, no publicado.
//
// Duas coisas que o dono pediu juntas, e que andam juntas de propósito: a
// equipe abre o CRM com o painel já contando de 14/12 E com os leads do closer
// que saiu já marcados. Fazer em dois momentos deixaria uma janela em que há 4
// leads sem closer e sem aviso nenhum na tela.
//
// NADA É APAGADO E NADA É ARQUIVADO AQUI. Diferente de `reset-metricas.mjs`,
// este script manda as listas VAZIAS: ele só move a DATA. O que já estava
// arquivado continua arquivado (o comando junta em vez de substituir), e lead,
// call e venda antigos seguem no banco, no histórico e no Financeiro.
//
//   node scripts/corte-14-12.mjs              ensaio: mostra e não grava
//   node scripts/corte-14-12.mjs --aplicar
//
// Para voltar atrás: na Administração → Espaço de trabalho, "Voltar a contar
// desde o início" (ou `reset.desfazer`). A saída do Felipe se desfaz
// reativando o cadastro dele na tela de Equipe.
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const APLICAR = process.argv.includes("--aplicar");

/** 14/12/2026 00:00 em Brasília. Escrito em UTC porque é assim que o documento guarda. */
const CORTE = "2026-12-14T03:00:00.000Z";
const AVISO = "closer saiu — remarcar";
const SAI = "closer1@exemplo.com";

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

  let { state, revision } = await ler();
  const nome = (id) => state.members.find((m) => m.id === id)?.name || "—";
  const contato = (id) => state.contacts.find((c) => c.id === id)?.name || "sem nome";

  const felipe = state.members.find((m) => (m.email || "").toLowerCase() === SAI);
  if (!felipe) throw new Error(`não achei ${SAI} na equipe`);

  const afetados = state.deals.filter((d) => d.closerId === felipe.id && (d.stage === "scheduled" || d.stage === "booking"));

  console.log(`CORTE DAS MÉTRICAS`);
  console.log(`  de  ${state.reset?.em ? new Date(state.reset.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "sem corte"}`);
  console.log(`  para ${new Date(CORTE).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} (Brasília)`);
  console.log(`  arquivar: NADA (listas vazias). Já arquivado continua: ${state.reset?.cards?.length ?? 0} card(s)`);
  console.log(`\nSAI DA EQUIPE`);
  console.log(`  ${felipe.name} <${felipe.email}> · ${felipe.role} · ${felipe.active ? "ativo" : "já inativo"}`);
  console.log(`\nLEADS QUE GANHAM A ETIQUETA "${AVISO}" (${afetados.length})`);
  for (const d of afetados) console.log(`  ${contato(d.contactId)} · ${d.stage} · sdr ${nome(d.sdrId)}`);
  console.log(`\nNÃO MUDA: o closer continua no card, a etapa não muda, nada é redistribuído.`);

  if (!APLICAR) { console.log("\nEnsaio. Rode com --aplicar."); return; }

  // 1. A data. Listas vazias: só move o corte.
  let j = await mandar("reset.metricas", { em: CORTE, cards: [], calls: [], tasks: [], followups: [] }, revision);
  state = j.state; revision = j.revision ?? revision + 1;
  console.log(`\n✔ corte aplicado: ${new Date(state.reset.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`);

  // 2. A saída. O comando marca os leads sozinho (ver `member.save`).
  j = await mandar("member.save", {
    id: felipe.id, name: felipe.name, email: felipe.email, role: felipe.role,
    funcao: felipe.funcao || "", comissaoPercent: felipe.comissaoPercent ?? "",
    senior: !!felipe.senior, allLeads: !!felipe.allLeads, finance: !!felipe.finance,
    export: !!felipe.export, projects: felipe.projects || [], active: false,
  }, revision);
  state = j.state;

  const marcados = state.deals.filter((d) => (d.tags || []).includes(AVISO));
  const aindaAtivo = state.members.find((m) => m.id === felipe.id)?.active;
  console.log(`✔ ${felipe.name} desativado no CRM (active=${aindaAtivo})`);
  console.log(`✔ ${marcados.length} lead(s) com a etiqueta:`);
  for (const d of marcados) console.log(`    ${contato(d.contactId)} · ${d.stage}`);
  console.log(`\nFalta o login: a conta em \`users\` sai por SQL (o D1 é quem guarda o acesso).`);
});
