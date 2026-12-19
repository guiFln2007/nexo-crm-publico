// Teste no ar: cadastrar lead de contato que só tem card ARQUIVADO no reset.
//
// Em 14/12/2026 o Kaio não salvava lead depois do reset: repetido sem "usar
// existente", "sem permissão" com ele. Aqui uma conta de auditoria (SDR, não
// dona) cadastra: um lead novo, e um lead com o telefone de um contato
// só-arquivado, com e sem "usar existente", nos DOIS endereços. Os dados do
// contato vão iguais aos que ele já tem, para nada mudar nele. No fim, os
// cards de teste vão para a lixeira e são apagados pelo dono de auditoria (o
// contato real fica: o card arquivado continua apontando para ele).
//
//   node scripts/teste-no-ar-lead-arquivado.mjs
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const HOSTS = ["https://axo-crm.nexoborba.workers.dev", "https://nexo-crm.nexoborba.workers.dev"];
const PROJETO = "Mentoria AdsBorba";

await comContasDeAuditoria(async (vars) => {
  const entrar = async (base, email, senha) => {
    const r = await fetch(`${base}/api/auth`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ action: "login", email, password: senha }) });
    if (!r.ok) throw new Error(`login ${email} em ${base}: ${r.status}`);
    return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  };
  const ler = async (base, cookie) => { const r = await fetch(`${base}/api/crm`, { headers: { cookie }, redirect: "manual" }); if (!r.ok) throw new Error(`GET /api/crm ${base}: ${r.status}`); return r.json(); };
  const mandar = async (base, cookie, type, payload, revision) => {
    const r = await fetch(`${base}/api/crm`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", Origin: base, cookie }, body: JSON.stringify({ type, payload, revision }) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, j };
  };
  const criados = [];
  let falhas = 0;
  for (const base of HOSTS) {
    const dono = await entrar(base, vars.AUDIT_DONO_EMAIL, vars.AUDIT_DONO_SENHA);
    const sdr = await entrar(base, vars.AUDIT_SDR_EMAIL, vars.AUDIT_SDR_SENHA);
    // O dono enxerga o documento inteiro; o reset vem nele.
    const { state } = await ler(base, dono);
    // O contato só-arquivado vem de fora (CONTATO_ARQUIVADO), porque o GET filtra o arquivado.
    const sdrId = state.members.find((m) => m.email === vars.AUDIT_SDR_EMAIL)?.id;
    const casos = [{ nome: "lead novo", contato: { name: "Teste AXO Lead Novo", phone: `1195555${String(Date.now()).slice(-4)}`, email: "", instagram: "", company: "" } }];
    for (const [rotulo, reuse] of [["arquivado sem usar existente", false], ["arquivado com usar existente", true]]) casos.push({ nome: rotulo, reuse, arquivado: true });
    for (const caso of casos) {
      let { revision } = await ler(base, sdr);
      let payload;
      if (caso.arquivado) {
        const c = JSON.parse(process.env.CONTATO_ARQUIVADO);
        payload = { project: PROJETO, name: c.name, company: c.company || "", phone: c.phone, email: c.email || "", instagram: c.instagram || "", source: "WhatsApp", stage: "conversation", ownerId: sdrId, notes: "Teste AXO: pré-qualificação", reuseContact: caso.reuse };
      } else {
        payload = { project: PROJETO, ...caso.contato, source: "WhatsApp", stage: "conversation", ownerId: sdrId, notes: "Teste AXO: pré-qualificação" };
      }
      const r = await mandar(base, sdr, "lead.save", payload, revision);
      const ok = r.status === 200;
      if (!ok) falhas++;
      const novo = ok ? r.j.state.deals.find((d) => d.ownerId === sdrId && d.notes === "Teste AXO: pré-qualificação" && !criados.some((x) => x.id === d.id)) : null;
      if (novo) criados.push({ id: novo.id, base });
      console.log(`${base.includes("axo-crm") ? "host novo " : "host antigo"} · ${caso.nome.padEnd(30)} → HTTP ${r.status}${ok ? "" : " · " + (r.j.error || JSON.stringify(r.j).slice(0, 120))}`);
    }
    // Limpeza antes do próximo endereço: senão o contato já teria card ativo
    // (o de teste) e o caso "arquivado" deixaria de ser arquivado.
    for (const { id } of criados.splice(0)) {
      const { revision } = await ler(base, dono);
      let r = await mandar(base, dono, "lead.lixeira", { dealId: id }, revision);
      r = await mandar(base, dono, "lead.apagar", { dealId: id }, r.j.revision ?? revision + 1);
      console.log(`  limpeza ${id.slice(0, 8)} → ${r.status}`);
    }
  }
  if (falhas) process.exitCode = 1;
});
