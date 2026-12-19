// Põe no CRM publicado as origens de funil que faltam.
//
// `ensureProject` só semeia as origens quando a operação NÃO tem nenhuma: a
// operação de verdade já tinha as seis primeiras, então as seis que entraram
// depois (direct, WhatsApp, Aluno LTG, Aluno LTA, Indicação, Outro) não
// apareceriam nunca no formulário de lead sem alguém pedir.
//
// Quem faz isso é o comando `funnel.defaults`, que é idempotente: ele adiciona
// o que falta e não toca no que existe — não duplica, não renomeia e não
// reativa origem arquivada. Rodar duas vezes dá o mesmo resultado.
//
// Pela API, e não por SQL, de propósito: o documento do CRM tem meio megabyte
// e `wrangler d1 execute` não dá conta dele (ENAMETOOLONG no Windows,
// SQLITE_TOOBIG por arquivo). O comando também é o único lugar que conhece as
// regras — revisão otimista inclusa.
//
//   node scripts/origens-do-funil.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");

await comContasDeAuditoria(async (vars) => {
  const entrar = await fetch(`${BASE}/api/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email: vars.AUDIT_DONO_EMAIL, password: vars.AUDIT_DONO_SENHA }),
  });
  if (!entrar.ok) throw new Error(`login falhou: ${entrar.status} ${(await entrar.text()).slice(0, 200)}`);
  const cookie = (entrar.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  if (!cookie) throw new Error("o login não devolveu cookie de sessão.");

  const ler = async () => {
    const r = await fetch(`${BASE}/api/crm`, { headers: { cookie } });
    if (!r.ok) throw new Error(`leitura falhou: ${r.status}`);
    return r.json();
  };

  let { state, revision, actor } = await ler();
  console.log(`entrei como ${actor.name} · isOwner=${actor.isOwner} · papel=${actor.role} · operações=${(actor.projects||[]).join(",")||"(nenhuma)"}`);
  const operacoes = state.projects ?? [];
  console.log(`operações: ${operacoes.join(", ") || "(nenhuma)"}`);

  for (const project of operacoes) {
    const antes = state.funnels.filter((f) => f.project === project).map((f) => f.name);
    const r = await fetch(`${BASE}/api/crm`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify({ type: "funnel.defaults", payload: { project }, revision }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.log(`  ${project}: ERRO ${j.error || r.status}`); continue; }
    state = j.state; revision = j.revision;
    const depois = state.funnels.filter((f) => f.project === project).map((f) => f.name);
    const novas = depois.filter((n) => !antes.includes(n));
    console.log(`  ${project}: ${depois.length} origens${novas.length ? ` · entraram: ${novas.join(", ")}` : " · nada a fazer"}`);
  }
});
