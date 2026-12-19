// Mandar o link de PRIMEIRO ACESSO para quem já tem conta no CRM.
//
//   node scripts/mandar-primeiro-acesso.mjs --para=a@b.com,c@d.com              ensaio
//   node scripts/mandar-primeiro-acesso.mjs --para=a@b.com,c@d.com --aplicar    manda
//
// Serve para o caso em que o ENDEREÇO mudou e a pessoa precisa definir a senha
// no endereço novo — a conta, o id, a agenda e o histórico continuam os mesmos
// (ver `scripts/trocar-email.mjs`).
//
// O ensaio é o mesmo de `liberar-equipe.mjs`, e existe pela mesma razão: ele
// faz o caminho inteiro com um endereço `@nexo.local` e confere que o link
// aponta para o host publicado, ANTES de o primeiro e-mail de verdade sair.
// Para endereço de teste a fila guarda a linha SEM O CORPO, de propósito, e o
// link volta na resposta da API — é por isso que dá para conferir sem mandar
// nada para ninguém.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const APLICAR = process.argv.includes("--aplicar");
const PARA = arg("para", "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const OPERACAO = "Mentoria AdsBorba";
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

if (!PARA.length) { console.log("falta --para=<email>[,<email>]"); process.exit(2); }

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;

function d1(sql) {
  const saida = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}
const linkDoHtml = (html) => (String(html).match(/https?:\/\/[^"'\s<>]*\/definir-senha\?token=[A-Za-z0-9._-]+/) || [])[0] || "";
const ehLocal = (url) => /127\.0\.0\.1|localhost|0\.0\.0\.0|\.local(?::|\/|$)/i.test(url);

const chave = (() => {
  for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
    const m = /^RESEND_API_KEY\s*=\s*(.*)$/.exec(l.trim());
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  return "";
})();

/** O estado no Resend. `queued` não é entregue: espera virar outra coisa. */
async function estadoNoResend(resendId, tentativas = 12) {
  if (!chave || !resendId) return "sem id";
  for (let i = 0; i < tentativas; i += 1) {
    const r = await fetch(`https://api.resend.com/emails/${resendId}`, { headers: { Authorization: `Bearer ${chave}` } });
    const j = await r.json().catch(() => ({}));
    const estado = j.last_event || j.status || "?";
    if (estado !== "queued" || i === tentativas - 1) return estado;
    await dormir(2500);
  }
  return "?";
}

console.log(APLICAR ? "APLICANDO\n" : "ENSAIO — nenhum e-mail sai para a equipe\n");

await comContasDeAuditoria(async (vars) => {
  const entrar = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email: vars.AUDIT_DONO_EMAIL, password: vars.AUDIT_DONO_SENHA }),
  });
  if (!entrar.ok) throw new Error(`login falhou: ${entrar.status}`);
  const cookie = (entrar.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const equipe = async (corpo) => {
    const r = await fetch(`${BASE}/api/equipe`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify(corpo),
    });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };

  // ------------------------------------------------------------- quem recebe
  console.log("Quem vai receber:");
  const alvos = [];
  for (const email of PARA) {
    const u = d1(`SELECT id, name, role, active FROM users WHERE email = ${cita(email)}`)[0];
    if (!u) { falha(`${email}: não existe conta com este endereço`); continue; }
    if (!u.active) { falha(`${email}: a conta está desativada`); continue; }
    ok(`${u.name} <${email}> · id ${u.id.slice(0, 8)} · ${u.role}`);
    alvos.push({ ...u, email });
  }
  if (!alvos.length || falhas.length) { console.log("\nNada a fazer."); return; }

  // ------------------------------------------------------------------ ensaio
  console.log("\nEnsaio do link (endereço de auditoria, não vai ao Resend):");
  const emailEnsaio = `auditoria+acesso-${Date.now().toString().slice(-6)}@nexo.local`;
  let idEnsaio = "";
  try {
    const r = await equipe({ action: "criar", email: emailEnsaio, nome: "Auditoria Acesso", papel: "SDR", operacoes: [OPERACAO] });
    if (!r.ok) { falha(`o ensaio não passou: ${r.status} ${r.error || ""}`); return; }
    idEnsaio = r.id;
    if (/endereco de teste/i.test(String(r.motivo || ""))) ok(`endereço de auditoria barrado antes do Resend (motivo: ${r.motivo})`);
    else falha(`o convite de auditoria não foi barrado (motivo: ${r.motivo ?? "nenhum"})`);
    const link = String(r.link || "");
    if (!link) falha("a API não devolveu o link");
    else if (ehLocal(link)) falha(`O LINK APONTA PARA A MÁQUINA: ${link}`);
    else if (!link.startsWith(`${BASE}/definir-senha?token=`)) falha(`o link não é o endereço publicado: ${link.replace(/token=.*/, "token=…")}`);
    else ok(`o link aponta para produção: ${link.replace(/token=.*/, "token=…")}`);
  } finally {
    if (idEnsaio) {
      d1(`DELETE FROM invites WHERE user_id = ${cita(idEnsaio)}; DELETE FROM sessions WHERE user_id = ${cita(idEnsaio)}; DELETE FROM users WHERE id = ${cita(idEnsaio)}; DELETE FROM email_fila WHERE para = ${cita(emailEnsaio)}`);
      ok("limpeza do ensaio: conta, convite e fila apagados");
      /* `member.save` não apaga ninguém: a pessoa de ensaio é desativada e o
         e-mail zerado, para não ocupar o endereço. */
      const doc = await (await fetch(`${BASE}/api/crm`, { headers: { cookie } })).json();
      const m = doc.state.members.find((x) => x.id === idEnsaio);
      if (m) {
        const rev = doc.revision;
        await fetch(`${BASE}/api/crm`, {
          method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
          body: JSON.stringify({ type: "member.save", payload: { ...m, email: "", active: false, name: `${m.name} (ensaio, apagar)` }, revision: rev }),
        });
        ok("e sai do documento da equipe");
      }
    }
  }
  if (falhas.length) { console.log("\nO ensaio falhou. Nada foi enviado."); return; }

  if (!APLICAR) {
    console.log("\nEnsaio passou. Nenhum e-mail foi enviado.");
    console.log(`Para mandar de verdade: node scripts/mandar-primeiro-acesso.mjs --para=${PARA.join(",")} --aplicar\n`);
    for (const a of alvos) console.log(`  vai receber: ${a.name} <${a.email}>`);
    return;
  }

  // ----------------------------------------------------------------- enviar
  console.log("\nEnviando:");
  for (const a of alvos) {
    /* O campo é `userId`, e não `id`: com `id` a rota responde 404 "Membro
       não encontrado", que parece conta inexistente e não parâmetro errado. */
    const r = await equipe({ action: "convidar", userId: a.id });
    if (!r.ok) { falha(`${a.name}: ${r.status} ${r.error || ""}`); continue; }
    ok(`${a.name} <${a.email}>: ${r.enviado ? "enviado" : `NÃO enviado (${r.motivo || "?"})`}`);
  }

  console.log("\nO link que foi para a fila:");
  for (const a of alvos) {
    const fila = d1(`SELECT estado, html, resend_id, erro FROM email_fila WHERE para = ${cita(a.email)} ORDER BY criado_em DESC LIMIT 1`)[0];
    if (!fila) { falha(`${a.name}: nenhum e-mail na fila`); continue; }
    const link = linkDoHtml(fila.html);
    if (ehLocal(link)) falha(`${a.name}: O LINK APONTA PARA A MÁQUINA (${link})`);
    else if (!link) falha(`${a.name}: sem link no corpo`);
    else ok(`${a.name}: ${link.replace(/token=.*/, "token=…")} · fila "${fila.estado}"${fila.erro ? ` · erro ${fila.erro}` : ""}`);
  }

  console.log("\nEstado no Resend:");
  for (const a of alvos) {
    const fila = d1(`SELECT resend_id FROM email_fila WHERE para = ${cita(a.email)} ORDER BY criado_em DESC LIMIT 1`)[0];
    const estado = await estadoNoResend(fila?.resend_id);
    if (estado === "delivered") ok(`${a.name} <${a.email}>: delivered`);
    else falha(`${a.name} <${a.email}>: ${estado}`);
  }
});

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); process.exitCode = 1; }
else console.log(APLICAR ? "Enviado e conferido." : "Ensaio passou.");
