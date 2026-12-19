// Arquiva as origens de funil que saíram da lista.
//
// A lista de origens foi trocada pela que a equipe usa de verdade (YouTube,
// Story de isca, Story com formulário, Chamou pelo story, Grupo de networking,
// WhatsApp, Aluno LTG, Aluno LTA, Indicação, Outro). As antigas continuam no
// documento porque LEAD JÁ CADASTRADO aponta para elas — apagar reescreveria a
// história de quem veio de onde.
//
// Arquivar resolve as duas pontas: a origem sai do formulário de lead novo e
// continua aparecendo na ficha de quem já tinha ela. É reversível num clique
// em Aquisição > Modelos padrão.
//
//   node scripts/arquivar-origens-antigas.mjs            ensaio: só mostra
//   node scripts/arquivar-origens-antigas.mjs --arquivar
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const GRAVAR = process.argv.includes("--arquivar");

/** O que sai de circulação, pelo nome exato que está no documento. */
const APOSENTADAS = [
  "Story · isca → página de vendas",   // virou "Story de isca"
  "Story · formulário",                 // virou "Story com formulário"
  "Tráfego pago",                       // fora da lista da equipe
  "Direto / indicação / outros",        // virou "Indicação" e "Outro"
];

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

  let { state, revision } = await ler();
  const alvos = state.funnels.filter((f) => f.active && APOSENTADAS.includes(f.name));
  const usos = (id) => state.deals.filter((d) => d.funnelId === id).length;

  console.log(`${state.funnels.filter((f) => f.active).length} origens ativas hoje.`);
  for (const f of alvos) console.log(`  arquivar: ${f.name} (${f.project}) · ${usos(f.id)} lead(s) apontam para ela`);
  if (!alvos.length) { console.log("Nada a arquivar."); return; }
  if (!GRAVAR) { console.log("\nEnsaio. Rode com --arquivar para aplicar."); return; }

  for (const f of alvos) {
    const r = await fetch(`${BASE}/api/crm`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify({ type: "funnel.toggle", payload: { id: f.id, active: false }, revision }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.log(`  ERRO em ${f.name}: ${j.error || r.status}`); continue; }
    state = j.state; revision = j.revision;
    console.log(`  arquivada: ${f.name}`);
  }
  console.log(`\nSobraram ${state.funnels.filter((f) => f.active).length} origens ativas:`);
  for (const f of state.funnels.filter((x) => x.active)) console.log(`  ${f.name}`);
});
