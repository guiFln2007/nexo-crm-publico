// Prova no PUBLICADO o formulário de aplicação do Projeto 0 aos 100k.
//
//   FORM_TOKEN_FILE=<arquivo com o token> node scripts/teste-no-ar-aplicacao.mjs [--push=<e-mail>]
//
// O que confere: a página /aplicacao abre com as perguntas, o envio vira lead
// em "Em conversa" na operação Mentoria AdsBorba com a origem "Projeto 0 aos
// 100k", score e respostas na ficha; o reenvio NÃO duplica e registra no
// histórico; e o push sai.
//
// Aviso de lead novo vai para o dono, os Administradores e TODOS os SDRs. Para
// não acordar a equipe com um lead que vai ser apagado, o teste usa o modo de
// teste da rota (`x-nexo-teste-push`, só com o FORM_TOKEN): o primeiro envio
// avisa só `--push` (padrão: o dono do CRM), o segundo não avisa ninguém.
// O lead de teste é apagado no `finally`, aconteça o que acontecer.
import { readFileSync } from "node:fs";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const TOKEN = readFileSync(process.env.FORM_TOKEN_FILE, "utf8").trim();
const EMAIL = "auditoria-aplicacao@nexo.local";
const NOME = "Auditoria Aplicacao AXO";
const mascara = (e) => (e ? `${e.slice(0, 2)}***@${e.split("@")[1] || ""}` : "-");

const corpo = (extra = {}) => ({
  respostas: { objetivo: 2, momento: 3, faturamento: 1, trafego: 0, trava: [0, 2], tempo: 2, porque_agora: "Teste automatico de auditoria, apagado em seguida.", investimento: 3, inicio: 0 },
  contato: { nome: NOME, whatsapp: "11955550002", email: EMAIL, instagram: "@auditoria.axo" },
  utm: { utm_source: "auditoria" }, site: "", t: 8000, ...extra,
});

await comContasDeAuditoria(async (vars) => {
  const entrar = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email: vars.AUDIT_DONO_EMAIL, password: vars.AUDIT_DONO_SENHA }),
  });
  if (!entrar.ok) throw new Error(`login falhou: ${entrar.status}`);
  const cookie = (entrar.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const ler = async () => { const r = await fetch(`${BASE}/api/crm`, { headers: { cookie } }); if (!r.ok) throw new Error(`leitura ${r.status}`); return r.json(); };
  const mandar = async (type, payload, revision) => {
    const r = await fetch(`${BASE}/api/crm`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie }, body: JSON.stringify({ type, payload, revision }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `${type} ${r.status}`); return j;
  };
  const leadsDeTeste = (state) => {
    const ids = state.contacts.filter((c) => c.email === EMAIL).map((c) => c.id);
    return state.deals.filter((d) => ids.includes(d.contactId));
  };
  const enviar = (destinoPush) => fetch(`${BASE}/api/aplicacao`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE, "x-nexo-form-token": TOKEN, "x-nexo-teste-push": destinoPush },
    body: JSON.stringify(corpo()),
  });

  let falhas = 0;
  const ok = (cond, msg) => { console.log(`${cond ? "✔" : "✖"} ${msg}`); if (!cond) falhas++; };
  try {
    const pag = await fetch(`${BASE}/aplicacao`);
    const html = await pag.text();
    ok(pag.status === 200 && html.includes('"porque_agora"') && !html.includes("__PERGUNTAS__"), `GET /aplicacao ${pag.status}, perguntas injetadas`);

    let { state } = await ler();
    ok(state.projects.includes("Mentoria AdsBorba"), `operação Mentoria AdsBorba existe (${state.projects.join(", ")})`);
    ok(leadsDeTeste(state).length === 0, "nenhum lead de auditoria sobrando de antes");
    const push = (arg("push", "") || state.members.find((m) => m.id === state.ownerId)?.email || "").toLowerCase();
    console.log(`push de teste só para: ${mascara(push)}`);

    const t0 = Date.now();
    const r1 = await enviar(push);
    const ms = Date.now() - t0;
    const j1 = await r1.json().catch(() => ({}));
    ok(r1.status === 200 && j1.ok, `envio 1 → ${r1.status} em ${ms} ms (gravou e disparou o push antes de responder)`);
    ok(j1.avisados > 0, `push entregue ao serviço de push: ${j1.avisados} pessoa(s)`);

    ({ state } = await ler());
    let leads = leadsDeTeste(state);
    const d = leads[0];
    ok(leads.length === 1, `um lead criado (${leads.length})`);
    if (d) {
      ok(d.stage === "conversation", `etapa: ${d.stage}`);
      ok(d.project === "Mentoria AdsBorba", `operação: ${d.project}`);
      ok(state.funnels.find((f) => f.id === d.funnelId)?.name === "Projeto 0 aos 100k", `origem: ${state.funnels.find((f) => f.id === d.funnelId)?.name}`);
      ok(d.fields?.["Score 0 aos 100k"] === "75/100", `score na ficha: ${d.fields?.["Score 0 aos 100k"]}`);
      ok(Object.keys(d.fields || {}).length >= 11, `campos na ficha: ${Object.keys(d.fields || {}).length}`);
      ok(!d.sdrId, "sem SDR atribuído (rodízio desligado): o card fica livre para quem pegar");
      console.log(`  link do aviso: ${BASE}/?lead=${d.id}`);
    }

    const r2 = await enviar("ninguem@nexo.local");
    const j2 = await r2.json().catch(() => ({}));
    ok(r2.status === 200 && j2.avisados === 0, `envio 2 (mesmo e-mail) → ${r2.status}, push para ninguém`);
    ({ state } = await ler());
    leads = leadsDeTeste(state);
    ok(leads.length === 1, `reenvio não duplicou (${leads.length} card)`);
    ok(/Já estava no CRM/.test(leads[0]?.history?.[0]?.text || ""), "reenvio registrado no histórico");

    const semOrigem = await fetch(`${BASE}/api/aplicacao`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo()) });
    ok(semOrigem.status === 403, `POST sem Origin → ${semOrigem.status}`);
  } finally {
    let { state, revision } = await ler();
    for (const d of leadsDeTeste(state)) {
      const k = await mandar("lead.lixeira", { dealId: d.id }, revision);
      const a = await mandar("lead.apagar", { dealId: d.id }, k.revision ?? revision + 1);
      revision = a.revision ?? revision + 2;
    }
    const fim = await ler();
    const sobrou = leadsDeTeste(fim.state).length + fim.state.contacts.filter((c) => c.email === EMAIL).length;
    console.log(sobrou ? `✖ sobrou lead/contato de teste: ${sobrou}` : "✔ lead de teste apagado");
    if (sobrou) falhas++;
  }
  if (falhas) { console.log(`\n${falhas} falha(s)`); process.exitCode = 1; } else console.log("\ntudo certo");
});
