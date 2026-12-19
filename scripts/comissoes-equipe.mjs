// Grava o combinado de comissão no CRM publicado.
//
// A regra de 28/11/2026 é a divisão de UM bolo, e por isso ela tem duas
// metades em lugares diferentes:
//
//   o COMBINADO (dono 50%, SDR comum 5%, closer comum 10%) mora em
//   `state.divisao`, porque é da operação e não de ninguém;
//   a MARCA DE SÊNIOR mora na ficha de cada pessoa, porque é dela.
//
// O que sobra dos 50% da equipe, depois de pagar o papel de quem é comum, é
// dividido igualmente entre os sêniores — participando da venda ou não.
//
// Ensaio por padrão: mostra o que mudaria e não grava.
//
//   node scripts/comissoes-equipe.mjs
//   node scripts/comissoes-equipe.mjs --aplicar
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const APLICAR = process.argv.includes("--aplicar");

const COMBINADO = { donoPercent: 50, sdrPercent: 5, closerPercent: 10 };
/* Quem é sênior, por e-mail: id é o que não erra, e-mail é o que o dono
   reconhece ao ler este arquivo. */
const SENIORES = ["closer.senior@exemplo.com", "sdr.senior@exemplo.com"];

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const pct = (v) => (v === null || v === undefined || v === "" ? "—" : `${v}%`);

await comContasDeAuditoria(async (vars) => {
  const entrar = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email: vars.AUDIT_DONO_EMAIL, password: vars.AUDIT_DONO_SENHA }),
  });
  if (!entrar.ok) throw new Error(`login falhou: ${entrar.status}`);
  const cookie = (entrar.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");

  const documento = async () => (await fetch(`${BASE}/api/crm`, { headers: { cookie } })).json();
  const comando = async (type, payload) => {
    const { revision } = await documento();
    const r = await fetch(`${BASE}/api/crm`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify({ type, payload, revision }),
    });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };

  let doc = await documento();
  console.log(`\n${APLICAR ? "Gravando" : "Ensaio"} do combinado:\n`);

  // ---------------------------------------------------- o combinado da operação
  const d = doc.state.divisao ?? {};
  const antes = `dono ${pct(d.donoPercent)} · SDR comum ${pct(d.sdrPercent)} · closer comum ${pct(d.closerPercent)}`;
  const depois = `dono ${pct(COMBINADO.donoPercent)} · SDR comum ${pct(COMBINADO.sdrPercent)} · closer comum ${pct(COMBINADO.closerPercent)}`;
  if (antes === depois) ok(`a divisão já está assim — ${depois}`);
  else if (!APLICAR) ok(`divisão:\n           de  ${antes}\n           para ${depois}`);
  else {
    /* `divisao.save` remonta o objeto inteiro: mandar só os percentuais
       apagaria os sócios e o rodízio. */
    const r = await comando("divisao.save", {
      ...COMBINADO,
      socios: (d.socios ?? []).map((s) => ({ id: s.id, nome: s.nome, email: s.email, percent: s.percent })),
      rodizioInicio: d.rodizio?.inicio ?? "", rodizioFim: d.rodizio?.fim ?? "", rodizioDias: d.rodizio?.dias ?? [],
      rodizioLeadsAtivo: doc.state.rodizioLeads?.ativo ?? false,
      rodizioLeadsMinutos: doc.state.rodizioLeads?.minutos ?? 15,
    });
    if (r.error) falha(`divisão: ${r.error}`);
    else { ok(`divisão: ${depois}`); doc = await documento(); }
  }

  // ------------------------------------------------------------- os sêniores
  for (const m of doc.state.members.filter((x) => x.active)) {
    const deveSer = SENIORES.includes((m.email || "").toLowerCase());
    if (!!m.senior === deveSer) {
      if (deveSer) ok(`${m.name}: sênior`);
      continue;
    }
    if (!APLICAR) { ok(`${m.name}: ${m.senior ? "sênior -> comum" : "comum -> SÊNIOR"}`); continue; }
    /* O membro INTEIRO no payload: `member.save` remonta a ficha a partir do
       que recebe, então mandar só a marca zeraria função, operações e
       permissões. */
    const r = await comando("member.save", { ...m, senior: deveSer });
    if (r.error) falha(`${m.name}: ${r.error}`);
    else ok(`${m.name}: ${deveSer ? "agora é SÊNIOR" : "deixou de ser sênior"}`);
  }

  // ----------------------------------------------------------------- o retrato
  const fim = await documento();
  const f = fim.state.divisao ?? {};
  const seniores = fim.state.members.filter((m) => m.senior && m.active).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const equipe = 100 - (Number(f.donoPercent) || 0);

  console.log("\n--- como ficou ---");
  console.log(`  dono ${pct(f.donoPercent)} · equipe ${equipe}% (SDR comum ${pct(f.sdrPercent)}, closer comum ${pct(f.closerPercent)})`);
  console.log(`  sêniores: ${seniores.map((s) => s.name).join(" e ") || "NENHUM"}`);
  if (seniores.length) {
    const cada = (p) => (p / seniores.length).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    console.log(`  cada sênior leva: ${cada(equipe - (Number(f.sdrPercent) || 0) - (Number(f.closerPercent) || 0))}% com SDR e closer comuns · ` +
      `${cada(equipe - (Number(f.closerPercent) || 0))}% só com closer comum · ` +
      `${cada(equipe - (Number(f.sdrPercent) || 0))}% só com SDR comum · ` +
      `${cada(equipe)}% quando a venda é só deles`);
  } else falha("nenhum sênior marcado: a sobra da equipe fica sem dono");

  console.log("\n  equipe:");
  for (const m of fim.state.members.filter((x) => x.active)) {
    console.log(`    ${m.name.padEnd(18)} ${String(m.funcao || m.role).padEnd(14)} ${m.senior ? "SÊNIOR" : ""}`);
  }
});

console.log("");
if (!falhas.length) console.log(APLICAR ? "Combinado gravado." : "Ensaio: nada foi gravado. Use --aplicar.");
else { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); }
process.exitCode = falhas.length ? 1 : 0;
