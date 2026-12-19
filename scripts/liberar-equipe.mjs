// Dar acesso à equipe de verdade, no CRM publicado, e mandar os convites.
//
// Duas situações, e confundi-las custa caro (ver CLAUDE.md > "Dar acesso a quem
// já está na equipe"):
//
//   LIGAR   quem JÁ está no documento do CRM, com agenda e histórico amarrados
//           ao id dele. A conta nasce com o MESMO id (`liberar-acesso`), e o
//           e-mail entra na ficha que existe. Usar o formulário aqui criaria
//           uma SEGUNDA pessoa, e o erro só aparece dias depois.
//   CRIAR   gente nova, que não está em lugar nenhum (`criar`).
//
// O ensaio (padrão) não manda nada para ninguém: ele faz o caminho inteiro com
// um endereço `@nexo.local`, lê o link do convite na fila e confere que ele
// aponta para produção. É a resposta para "nenhum convite sai com 127.0.0.1"
// antes de o primeiro e-mail sair, e não depois.
//
//   node scripts/liberar-equipe.mjs              ensaio: confere e não manda
//   node scripts/liberar-equipe.mjs --aplicar    manda os convites
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const APLICAR = process.argv.includes("--aplicar");
const OPERACAO = "Mentoria AdsBorba";

/* Quem entra, e por qual caminho. O id é a prova de que a pessoa é a MESMA:
   10 regras de agenda cada, cadastradas em 19/11. */
const LIGAR = [
  { memberId: "c2d509b7-e1cc-4e58-b815-cd8080aeac41", de: "Felipe", nome: "Closer Um", email: "closer1@exemplo.com" },
  { memberId: "d665ef10-b957-403a-a13d-d2e6485629a2", de: "Matheus", nome: "Closer Dois", email: "closer2@exemplo.com" },
  { memberId: "0b978617-bde1-458f-a273-a14f692d17df", de: "Acácio", nome: "Acácio", email: "closer3@exemplo.com" },
];
const CRIAR = [
  { nome: "SDR Dois", email: "sdr2@exemplo.com", papel: "SDR" },
];
/* Quem NÃO se toca. Só se confere o cargo. */
const CONFERIR = [
  { email: "closer.senior@exemplo.com", nome: "Closer Sênior", cargo: "Administrador", funcao: "Closer" },
  { email: "sdr.senior@exemplo.com", nome: "SDR Sênior", cargo: "Administrador", funcao: "SDR" },
];

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function d1(sql) {
  const limpo = sql.replace(/\s+/g, " ").trim();
  const saida = execSync(`npx wrangler d1 execute nexo-crm --remote --command "${limpo}" --json`,
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  try { return JSON.parse(saida.slice(saida.indexOf("[")))?.[0]?.results ?? []; } catch { return []; }
}
const aspas = (v) => `'${String(v).replace(/'/g, "''")}'`;

/** O link de primeiro acesso, tirado do HTML que foi para a fila. */
const linkDoHtml = (html) => (String(html).match(/https?:\/\/[^"'\s<>]*\/definir-senha\?token=[A-Za-z0-9._-]+/) || [])[0] || "";
/** O que nunca pode aparecer num convite. */
const ehLocal = (url) => /127\.0\.0\.1|localhost|0\.0\.0\.0|\.local(?::|\/|$)/i.test(url);

const chave = (() => {
  for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
    const m = /^RESEND_API_KEY\s*=\s*(.*)$/.exec(l.trim());
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  return "";
})();

/** O estado no Resend, pelo id que a fila guardou. `queued` não é entregue. */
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
  const documento = async () => {
    const r = await fetch(`${BASE}/api/crm`, { headers: { cookie } });
    return r.json();
  };
  const comando = async (type, payload) => {
    const { revision } = await documento();
    const r = await fetch(`${BASE}/api/crm`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify({ type, payload, revision }),
    });
    return { status: status0(r), ...(await r.json().catch(() => ({}))) };
  };
  const status0 = (r) => r.status;

  // ------------------------------------------------------------------ cargos
  console.log("\nQuem já tem conta (não se toca, só se confere):");
  const doc = await documento();
  for (const c of CONFERIR) {
    const m = doc.state.members.find((x) => (x.email || "").toLowerCase() === c.email);
    const u = d1(`SELECT role, active, last_login_at FROM users WHERE email = ${aspas(c.email)}`)[0];
    if (!m) { falha(`${c.nome}: não está no documento`); continue; }
    const certo = m.role === c.cargo && m.funcao === c.funcao;
    const texto = `${c.nome} · cargo ${m.role} · função ${m.funcao || "—"} · conta ${u ? (u.active ? "ativa" : "DESATIVADA") : "NÃO EXISTE"} · ${u?.last_login_at ? `último acesso ${u.last_login_at.slice(0, 10)}` : "nunca entrou"} · users.role ${u?.role ?? "—"}`;
    if (certo) ok(texto); else falha(`${texto} (esperado cargo ${c.cargo}, função ${c.funcao})`);
  }

  // ------------------------------------------------------------------ ensaio
  console.log(`\nEnsaio do convite (endereço de auditoria, não vai ao Resend):`);
  const emailEnsaio = `auditoria+convite-${Date.now().toString().slice(-6)}@nexo.local`;
  const nomeEnsaio = "Auditoria Convite";
  let idEnsaio = "";
  try {
    const r = await equipe({ action: "criar", email: emailEnsaio, nome: nomeEnsaio, papel: "SDR", operacoes: [OPERACAO] });
    if (!r.ok) { falha(`o ensaio não passou: ${r.status} ${r.error || ""}`); return; }
    idEnsaio = r.id;
    /* O link vem na RESPOSTA, não na fila: para endereço de teste o CRM guarda
       a linha sem o corpo, de propósito — é o que impede o convite de um teste
       de ser reenviado para alguém. E `enviado: false` é o próprio aviso de
       que nada saiu. O link da resposta é montado pelo mesmo
       `enderecoPublico(request)` que monta o dos convites de verdade, então é
       ele que responde "nenhum convite sai com 127.0.0.1". */
    /* `enviado: true` num endereço de teste é o contrato do CRM: quer dizer "o
       caminho funcionou", não "chegou". Quem diz se saiu é o `motivo` e a
       linha da fila. */
    if (/endereco de teste/i.test(String(r.motivo || ""))) ok(`endereço de auditoria barrado antes do Resend (motivo: ${r.motivo})`);
    else falha(`o convite de auditoria não foi barrado (motivo: ${r.motivo ?? "nenhum"}) — a guarda de endereço de teste não pegou`);
    const link = String(r.link || "");
    if (!link) falha("a API não devolveu o link de primeiro acesso");
    else if (ehLocal(link)) falha(`O LINK APONTA PARA A MÁQUINA: ${link}`);
    else if (!link.startsWith(`${BASE}/definir-senha?token=`)) falha(`o link não é o endereço publicado: ${link.replace(/token=.*/, "token=…")}`);
    else ok(`o link de primeiro acesso aponta para produção: ${link.replace(/token=.*/, "token=…")}`);
    const fila = d1(`SELECT estado, html, resend_id FROM email_fila WHERE para = ${aspas(emailEnsaio)}`)[0];
    if (!fila) falha("o convite do ensaio não entrou na fila");
    else if (fila.estado === "teste" && !fila.resend_id && !String(fila.html).length) ok("a linha da fila ficou como \"teste\", sem corpo e sem id do Resend");
    else falha(`a linha da fila saiu como "${fila.estado}" (resend_id ${fila.resend_id || "nenhum"}, corpo ${String(fila.html).length})`);
  } finally {
    if (idEnsaio) {
      d1(`DELETE FROM invites WHERE user_id = ${aspas(idEnsaio)}`);
      d1(`DELETE FROM sessions WHERE user_id = ${aspas(idEnsaio)}`);
      d1(`DELETE FROM users WHERE id = ${aspas(idEnsaio)}`);
      d1(`DELETE FROM email_fila WHERE para = ${aspas(emailEnsaio)}`);
      const sobrou = d1(`SELECT (SELECT COUNT(*) FROM users WHERE id = ${aspas(idEnsaio)}) AS conta,
                                (SELECT COUNT(*) FROM invites WHERE user_id = ${aspas(idEnsaio)}) AS convite,
                                (SELECT COUNT(*) FROM email_fila WHERE para = ${aspas(emailEnsaio)}) AS fila`)[0];
      ok(`limpeza do ensaio: conta ${sobrou?.conta} · convite ${sobrou?.convite} · fila ${sobrou?.fila}`);
      /* E sai do documento: `member.save` não apaga, então a pessoa de ensaio
         é desativada e o e-mail é zerado, para não ocupar o endereço. */
      const d = await documento();
      const m = d.state.members.find((x) => x.id === idEnsaio);
      if (m) {
        const fora = await comando("member.save", { ...m, email: "", active: false, name: `${m.name} (ensaio, apagar)` });
        ok(`e sai do documento: ${fora.ok || fora.revision ? "desativada" : `NÃO SAIU (${fora.error || fora.status})`}`);
      }
    }
  }
  if (falhas.length) { console.log("\nO ensaio falhou. Nada foi enviado para a equipe."); return; }

  if (!APLICAR) {
    console.log("\nEnsaio passou. Nenhum convite foi enviado.");
    console.log("Para ligar e convidar de verdade: node scripts/liberar-equipe.mjs --aplicar\n");
    console.log("Vai acontecer, nesta ordem:");
    for (const p of LIGAR) console.log(`  LIGAR  ${p.de} -> "${p.nome}" (${p.email}), mesmo id ${p.memberId.slice(0, 8)}, mantendo os horários`);
    for (const p of CRIAR) console.log(`  CRIAR  ${p.nome} (${p.email}) como ${p.papel}, cargo comum`);
    return;
  }

  // ----------------------------------------------------------------- aplicar
  const resultado = [];
  /* Quem já entrava ANTES desta rodada. Este script é rodado de novo toda vez
     que entra gente nova, e a lista inteira passa por aqui: criar de novo é o
     que a API recusa, e ela está certa. Pular não é falha — e o convite antigo
     dessa pessoa fica fora da conferência, senão o Resend diria "delivered"
     sobre um e-mail que não saiu agora. */
  const jaEntravam = new Set();

  console.log("\nLigando quem já está na equipe:");
  for (const p of LIGAR) {
    const antes = Number(d1(`SELECT COUNT(*) AS n FROM agenda_regras WHERE member_id = ${aspas(p.memberId)}`)[0]?.n ?? -1);
    const d = await documento();
    const membro = d.state.members.find((x) => x.id === p.memberId);
    if (!membro) { falha(`${p.de}: não achei o cadastro ${p.memberId}`); continue; }

    /* O nome vai ANTES: `liberar-acesso` grava a conta com `membro.name`, e
       conta criada com o nome velho ficaria "Felipe" na lista de acessos
       enquanto a equipe mostra "Closer Um". */
    if (membro.name !== p.nome) {
      const r = await comando("member.save", { ...membro, name: p.nome });
      if (r.error) { falha(`${p.de}: não consegui renomear (${r.error})`); continue; }
      ok(`${p.de} -> "${p.nome}" no cadastro`);
    }

    const jaTem = d1(`SELECT email FROM users WHERE id = ${aspas(p.memberId)}`)[0];
    if (jaTem) { ok(`${p.nome}: já entra com ${jaTem.email} — nada a fazer`); jaEntravam.add(p.email); continue; }

    const r = await equipe({ action: "liberar-acesso", memberId: p.memberId, email: p.email });
    if (!r.ok) { falha(`${p.nome}: ${r.status} ${r.error || ""}`); continue; }
    if (r.id !== p.memberId) { falha(`${p.nome}: a conta saiu com id ${r.id}, não ${p.memberId} — pessoa DUPLICADA`); continue; }

    const depois = Number(d1(`SELECT COUNT(*) AS n FROM agenda_regras WHERE member_id = ${aspas(p.memberId)}`)[0]?.n ?? -1);
    if (depois !== antes) falha(`${p.nome}: os horários mudaram de ${antes} para ${depois} regras`);
    else ok(`${p.nome}: conta no MESMO id, ${depois} regras de agenda intactas, convite ${r.enviado ? "enviado" : `NÃO enviado (${r.motivo || "?"})`}`);
    resultado.push({ ...p, caminho: "ligado", enviado: r.enviado, link: r.link });
  }

  console.log("\nCriando gente nova:");
  for (const p of CRIAR) {
    const jaTem = d1(`SELECT id FROM users WHERE email = ${aspas(p.email)}`)[0];
    if (jaTem) { ok(`${p.nome}: já tem conta — nada a fazer`); jaEntravam.add(p.email); continue; }

    const r = await equipe({ action: "criar", email: p.email, nome: p.nome, papel: p.papel, operacoes: [OPERACAO] });
    if (!r.ok) { falha(`${p.nome}: ${r.status} ${r.error || ""}`); continue; }
    const u = d1(`SELECT role FROM users WHERE id = ${aspas(r.id)}`)[0];
    if (u?.role === "admin") falha(`${p.nome}: a conta nasceu ADMIN, e devia ser cargo comum`);
    else ok(`${p.nome}: conta criada como ${p.papel} (users.role ${u?.role}), convite ${r.enviado ? "enviado" : `NÃO enviado (${r.motivo || "?"})`}`);
    resultado.push({ ...p, caminho: "criado", enviado: r.enviado, link: r.link });
  }

  // ----------------------------------------------------- os links e a entrega
  console.log("\nConferência dos convites na fila:");
  for (const p of [...LIGAR, ...CRIAR].filter((x) => !jaEntravam.has(x.email))) {
    const fila = d1(`SELECT estado, html, resend_id, erro FROM email_fila WHERE para = ${aspas(p.email)} ORDER BY criado_em DESC LIMIT 1`)[0];
    if (!fila) { falha(`${p.nome}: nenhum convite na fila`); continue; }
    const link = linkDoHtml(fila.html);
    if (ehLocal(link)) falha(`${p.nome}: O LINK APONTA PARA A MÁQUINA (${link})`);
    else if (!link) falha(`${p.nome}: sem link de primeiro acesso no corpo`);
    else ok(`${p.nome}: ${link.replace(/token=.*/, "token=…")} · fila "${fila.estado}"${fila.erro ? ` · erro ${fila.erro}` : ""}`);
  }

  console.log("\nEstado no Resend:");
  const entrega = {};
  for (const p of [...LIGAR, ...CRIAR].filter((x) => !jaEntravam.has(x.email))) {
    const fila = d1(`SELECT resend_id FROM email_fila WHERE para = ${aspas(p.email)} ORDER BY criado_em DESC LIMIT 1`)[0];
    const estado = await estadoNoResend(fila?.resend_id);
    entrega[p.email] = estado;
    if (estado === "delivered") ok(`${p.nome} <${p.email}>: delivered`);
    else falha(`${p.nome} <${p.email}>: ${estado}`);
  }

  // ------------------------------------------------------------------ o mapa
  const fim = await documento();
  const contas = d1("SELECT id, email, name, role, active FROM users ORDER BY name");
  console.log("\n--- quem entra no CRM ---");
  for (const u of contas) {
    const m = fim.state.members.find((x) => x.id === u.id || (x.email || "").toLowerCase() === u.email);
    const convite = d1(`SELECT COUNT(*) AS n FROM invites WHERE user_id = ${aspas(u.id)} AND used_at IS NULL AND expires_at > ${aspas(new Date().toISOString())}`)[0]?.n;
    const estado = entrega[u.email] ? `convite ${entrega[u.email]}` : (Number(convite) > 0 ? "convite pendente" : "sem convite aberto");
    console.log(`  ${(m?.name || u.name).padEnd(18)} ${u.email.padEnd(34)} cargo ${(m?.role || "—").padEnd(14)} função ${(m?.funcao || "—").padEnd(7)} ${estado}`);
  }
  console.log("\n--- na equipe e sem conta ---");
  const comConta = new Set(contas.flatMap((u) => [u.id, (u.email || "").toLowerCase()]));
  for (const m of fim.state.members.filter((m) => m.active && !comConta.has(m.id) && !comConta.has((m.email || "").toLowerCase()) && m.id !== fim.state.ownerId)) {
    console.log(`  ${m.name.padEnd(18)} ${(m.email || "(sem e-mail)").padEnd(34)} cargo ${(m.role || "—").padEnd(14)} função ${m.funcao || "—"}`);
  }
});

console.log("");
if (!falhas.length) console.log(APLICAR ? "Convites enviados e conferidos." : "Ensaio passou.");
else { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); }
process.exitCode = falhas.length ? 1 : 0;
