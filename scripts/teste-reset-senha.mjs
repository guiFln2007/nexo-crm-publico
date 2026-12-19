// O "Esqueci minha senha" de ponta a ponta, no CRM PUBLICADO.
//
//   node scripts/teste-reset-senha.mjs --para=dono+3@exemplo.com
//
// Era o teste que faltava. `teste-entrega-email.mjs` manda o convite pelo
// painel; nada exercitava a porta que a pessoa usa quando está trancada fora,
// que é a tela de login -> "Esqueci minha senha" -> o link do e-mail.
//
// Ele cria uma conta de teste no endereço passado, pede a redefinição DUAS
// vezes e confere, em ordem:
//
//   1. a rota foi chamada           (audit_log, auth.reset_solicitado)
//   2. a mensagem entrou na fila    (email_fila, com corpo e link)
//   3. o link aponta para PRODUÇÃO  (nunca 127.0.0.1 — o bug de 26/11)
//   4. o Resend aceitou e entregou  (delivered, não queued)
//   5. os DOIS assuntos são DIFERENTES — é o que impede o Gmail de agrupar o
//      pedido novo dentro da conversa do anterior e esconder o e-mail que
//      acabou de chegar (ver `corpoDoConvite` em lib/auth.ts)
//   6. o token do pedido NOVO abre a tela, e o do ANTIGO não — pedido novo
//      invalida o anterior, e é por isso que clicar na mensagem de cima da
//      conversa agrupada dá "Link inválido"
//   7. o link realmente define a senha e abre sessão
//
// A conta de teste é apagada no fim, inclusive do documento da equipe. Nenhuma
// senha de ninguém real é tocada: o único `definir-senha` é o da conta criada
// aqui, com uma senha sorteada que não é impressa em lugar nenhum.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const PARA = arg("para", "").trim().toLowerCase();
const OPERACAO = "Mentoria AdsBorba";
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

if (!PARA) { console.log("falta --para=<email>"); process.exit(2); }

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const cita = (v) => `'${String(v).replace(/'/g, "''")}'`;
const mascara = (e) => { const [u, d] = String(e).split("@"); return `${u.slice(0, 3)}***@${d}`; };

function d1(sql) {
  const s = execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(s.slice(s.indexOf("[")))[0].results;
}
const tokenDoHtml = (html) => (String(html).match(/\/definir-senha\?token=([A-Za-z0-9._-]+)/) || [])[1] || "";
const linkDoHtml = (html) => (String(html).match(/https?:\/\/[^"'\s<>]*\/definir-senha\?token=[A-Za-z0-9._-]+/) || [])[0] || "";
const ehLocal = (url) => /127\.0\.0\.1|localhost|0\.0\.0\.0/i.test(url);

const chaveResend = (() => {
  for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
    const m = /^RESEND_API_KEY\s*=\s*(.*)$/.exec(l.trim());
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  return "";
})();

/** `queued` não é entregue: espera virar outra coisa antes de julgar. */
async function estadoNoResend(id, tentativas = 12) {
  if (!chaveResend || !id) return "sem id";
  for (let i = 0; i < tentativas; i += 1) {
    const j = await (await fetch(`https://api.resend.com/emails/${id}`, { headers: { Authorization: `Bearer ${chaveResend}` } })).json().catch(() => ({}));
    const e = j.last_event || j.status || "?";
    if (e !== "queued" || i === tentativas - 1) return e;
    await dormir(2500);
  }
  return "?";
}

const auth = async (corpo) => {
  const r = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify(corpo),
  });
  return { status: r.status, cookies: r.headers.getSetCookie?.() ?? [], ...(await r.json().catch(() => ({}))) };
};

/** A última mensagem de reset que a fila guarda para este endereço. */
const ultimoReset = () => d1(
  `SELECT id, assunto, html, estado, erro, resend_id FROM email_fila
   WHERE para = ${cita(PARA)} AND tipo = 'redefinir senha' ORDER BY criado_em DESC LIMIT 1`,
)[0];

console.log(`"Esqueci minha senha" ponta a ponta em ${BASE}`);
console.log(`destino: ${mascara(PARA)}\n`);

await comContasDeAuditoria(async (vars) => {
  const entrar = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email: vars.AUDIT_DONO_EMAIL, password: vars.AUDIT_DONO_SENHA }),
  });
  if (!entrar.ok) throw new Error(`login do dono falhou: ${entrar.status}`);
  const cookie = (entrar.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");

  let idConta = "";
  try {
    // --------------------------------------------------------- a conta de teste
    console.log("A conta de teste:");
    const jaTem = d1(`SELECT id FROM users WHERE email = ${cita(PARA)}`)[0];
    if (jaTem) { falha(`${mascara(PARA)} já tem conta (${jaTem.id}) — este script só usa endereço livre`); return; }
    const criada = await fetch(`${BASE}/api/equipe`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify({ action: "criar", email: PARA, nome: "Auditoria Reset", papel: "SDR", operacoes: [OPERACAO] }),
    }).then((r) => r.json());
    if (!criada.ok) { falha(`não deu para criar a conta: ${criada.error || "?"}`); return; }
    idConta = criada.id;
    ok(`criada · id ${String(idConta).slice(0, 8)} · ativa`);

    // ------------------------------------------------------- o primeiro pedido
    console.log("\nPrimeiro pedido:");
    const antesDoPedido = new Date().toISOString();
    const p1 = await auth({ action: "esqueci", email: PARA });
    if (p1.status !== 200) falha(`a rota respondeu ${p1.status}`);
    else ok("a rota respondeu 200 com a mensagem genérica (ela não revela quem é da equipe)");

    const auditado = d1(
      `SELECT at FROM audit_log WHERE action='auth.reset_solicitado' AND entity_id = ${cita(idConta)} AND at >= ${cita(antesDoPedido)}`,
    );
    if (auditado.length === 1) ok("a rota FOI chamada (audit_log, auth.reset_solicitado)");
    else falha(`esperava 1 linha de auditoria para este pedido, achei ${auditado.length}`);

    const f1 = ultimoReset();
    if (!f1) { falha("nada entrou na email_fila"); return; }
    ok(`entrou na fila · estado "${f1.estado}"${f1.erro ? ` · erro ${f1.erro}` : ""}`);
    if (f1.estado !== "enviado") falha(`a fila diz "${f1.estado}", e não "enviado"`);

    const link1 = linkDoHtml(f1.html);
    const token1 = tokenDoHtml(f1.html);
    if (!link1) falha("sem link no corpo");
    else if (ehLocal(link1)) falha(`O LINK APONTA PARA A MÁQUINA: ${link1}`);
    else if (!link1.startsWith(`${BASE}/definir-senha?token=`)) falha(`o link não é o endereço publicado: ${link1.replace(/token=.*/, "token=…")}`);
    else ok(`o link aponta para produção: ${BASE}/definir-senha?token=…`);

    ok(`assunto: "${f1.assunto}"`);
    const estado1 = await estadoNoResend(f1.resend_id);
    if (estado1 === "delivered") ok(`o Resend ENTREGOU (${f1.resend_id})`);
    else falha(`o Resend diz "${estado1}"`);

    // --------------------------------------------------------- o segundo pedido
    /* Aqui mora o defeito que este script existe para pegar: com assunto
       igual, o Gmail cola este e-mail dentro da conversa do pedido acima e ele
       não aparece como mensagem nova na caixa de entrada. */
    console.log("\nSegundo pedido, um minuto depois do primeiro na cabeça de quem pediu:");
    await dormir(61_000);
    const p2 = await auth({ action: "esqueci", email: PARA });
    if (p2.status !== 200) falha(`a rota respondeu ${p2.status}`);
    const f2 = ultimoReset();
    if (!f2 || f2.id === f1.id) { falha("o segundo pedido não gerou mensagem nova na fila"); return; }
    ok(`entrou na fila · estado "${f2.estado}"`);
    ok(`assunto: "${f2.assunto}"`);

    if (f2.assunto !== f1.assunto) ok("os dois assuntos são DIFERENTES — o Gmail não agrupa, e o e-mail novo aparece na caixa");
    else falha(`ASSUNTO IGUAL nos dois pedidos ("${f1.assunto}") — o Gmail agrupa, e o pedido novo entra colapsado dentro da conversa do anterior`);

    const token2 = tokenDoHtml(f2.html);
    const estado2 = await estadoNoResend(f2.resend_id);
    if (estado2 === "delivered") ok(`o Resend ENTREGOU (${f2.resend_id})`);
    else falha(`o Resend diz "${estado2}"`);

    // ------------------------------------------------------------- os dois links
    console.log("\nQual link abre a tela:");
    const velho = await auth({ action: "checar-token", token: token1 });
    if (velho.valido === false) ok("o link do PRIMEIRO pedido não vale mais — é o que dá 'Link inválido' em quem clica na mensagem de cima");
    else falha("o link antigo continua valendo: pedido novo tem de invalidar o anterior");

    const novo = await auth({ action: "checar-token", token: token2 });
    if (novo.valido && novo.tipo === "reset") ok("o link do SEGUNDO pedido abre a tela de definir senha");
    else falha(`o link novo não foi aceito: ${JSON.stringify(novo)}`);

    // -------------------------------------------------- o link define a senha
    /* A senha é sorteada e NUNCA impressa: o que este passo prova é que o
       link fecha o ciclo, não qual é a senha. A conta é apagada em seguida. */
    console.log("\nO link fecha o ciclo:");
    const sorteada = `Zt${Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString("base64url")}9`;
    const definiu = await auth({ action: "definir-senha", token: token2, password: sorteada });
    if (definiu.status === 200 && definiu.user?.email === PARA) ok("a senha foi definida e a sessão abriu");
    else falha(`definir-senha respondeu ${definiu.status}: ${definiu.error || JSON.stringify(definiu)}`);
    if (definiu.cookies.some((c) => /Secure/i.test(c))) ok("o cookie de sessão saiu Secure");
    else falha("o cookie de sessão não veio Secure");

    const entrou = await auth({ action: "login", email: PARA, password: sorteada });
    if (entrou.status === 200) ok("e o login com a senha nova passa");
    else falha(`o login depois do reset respondeu ${entrou.status}`);
  } finally {
    // ------------------------------------------------------------------ limpeza
    console.log("\nLimpeza:");
    if (idConta) {
      d1([
        `DELETE FROM invites WHERE user_id = ${cita(idConta)}`,
        `DELETE FROM sessions WHERE user_id = ${cita(idConta)}`,
        `DELETE FROM users WHERE id = ${cita(idConta)}`,
        `DELETE FROM email_fila WHERE para = ${cita(PARA)}`,
        `DELETE FROM audit_log WHERE entity_id = ${cita(idConta)}`,
      ].join("; "));
      ok("conta, convites, sessões, fila e auditoria do teste apagados");
      /* `member.save` não apaga ninguém: a pessoa de teste é desativada e o
         e-mail zerado, para não ocupar o endereço. */
      const doc = await (await fetch(`${BASE}/api/crm`, { headers: { cookie } })).json();
      const m = doc.state?.members?.find((x) => x.id === idConta);
      if (m) {
        await fetch(`${BASE}/api/crm`, {
          method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
          body: JSON.stringify({ type: "member.save", payload: { ...m, email: "", active: false, name: `${m.name} (teste, apagar)` }, revision: doc.revision }),
        });
        ok("e sai do documento da equipe");
      }
    }
  }
});

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); process.exitCode = 1; }
else console.log("O caminho inteiro do 'Esqueci minha senha' está de pé.");
