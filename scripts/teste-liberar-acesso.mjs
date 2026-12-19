// Dar acesso a quem já está na equipe, pela tela.
//
// O risco aqui não é o botão não funcionar: é ele funcionar criando uma
// SEGUNDA pessoa. Acácio, Matheus e Felipe estão no CRM há semanas, com
// agenda, leads e vendas amarrados ao id deles. Uma conta com id novo faria
// a pessoa existir duas vezes — uma com o histórico, outra com o login — e
// isso só apareceria dias depois, quando o número não batesse.
//
// Por isso o teste olha o id: a conta criada tem de ser a MESMA do cadastro.
//
// Roda com uma pessoa de auditoria criada só no documento (sem conta), e
// apaga tudo no fim.
//
//   node scripts/teste-liberar-acesso.mjs --base=https://... [--local]
import {chromium} from "playwright";
import {execSync} from "node:child_process";
import {comContasDeAuditoria} from "./com-auditoria.mjs";

const arg = (n, d) => {const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d;};
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local");

const falhas = [];
const anota = (ok, texto) => {console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto);};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function d1(sql) {
  const limpo = sql.replace(/\s+/g, " ").trim();
  const saida = execSync(`npx wrangler d1 execute nexo-crm --remote --command "${limpo}" --json`,
    {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]});
  try { return JSON.parse(saida.slice(saida.indexOf("[")))?.[0]?.results ?? []; } catch { return []; }
}

const NOME = `Auditoria Sem Acesso ${Date.now().toString().slice(-5)}`;
const EMAIL = `auditoria+semacesso-${Date.now().toString().slice(-6)}@nexo.local`;

await comContasDeAuditoria(async (vars) => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({viewport: {width: 1440, height: 900}, ignoreHTTPSErrors: true, locale: "pt-BR"});
  const p = await ctx.newPage();
  p.setDefaultTimeout(30_000);
  let idDoMembro = "";
  try {
    await p.goto(BASE + "/", {waitUntil: "domcontentloaded"});
    await p.waitForSelector(".boot input, .app", {timeout: 60_000});
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars.AUDIT_DONO_EMAIL);
      await c.nth(1).fill(vars.AUDIT_DONO_SENHA);
      await p.getByRole("button", {name: /^\s*entrar/i}).first().click();
      await p.waitForSelector(".app", {timeout: 60_000});
    }
    await dormir(2500);

    /* Uma pessoa só no documento, sem conta: é exatamente a situação dos três
       closers. Entra pelo comando do CRM, que é como ela entraria na mão. */
    const criada = await p.evaluate(async (nome) => {
      const estado = await (await fetch("/api/crm", {credentials: "same-origin"})).json();
      const r = await fetch("/api/crm", {
        method: "POST", credentials: "same-origin", headers: {"content-type": "application/json"},
        body: JSON.stringify({
          type: "member.save", revision: estado.revision,
          payload: {name: nome, email: "", role: "Closer", projects: estado.state.projects.slice(0, 1), active: true},
        }),
      });
      const j = await r.json();
      return {ok: r.ok, erro: j.error, id: (j.state?.members ?? []).find((m) => m.name === nome)?.id ?? ""};
    }, NOME);
    anota(criada.ok && !!criada.id, `pessoa criada no CRM sem conta de acesso (${criada.erro ?? criada.id.slice(0, 8)})`);
    idDoMembro = criada.id;
    if (!idDoMembro) throw new Error("não consegui criar a pessoa de teste");

    const semConta = d1(`SELECT COUNT(*) AS tem FROM users WHERE id = '${idDoMembro}'`);
    anota(Number(semConta[0]?.tem ?? 1) === 0, "e ela realmente não tem conta no banco");

    // A tela mostra que essa pessoa não entra.
    await p.locator('.sidebar .nav-item[title="Equipe"]').click();
    await p.waitForSelector(".acesso-pendentes, .team-grid", {timeout: 30_000}).catch(() => null);
    await dormir(1500);
    const bloco = p.locator(".acesso-pendentes");
    anota(await bloco.count() > 0, "a tela avisa que há gente da equipe sem acesso");
    const linha = bloco.locator("li").filter({hasText: NOME});
    anota(await linha.count() === 1, `${NOME} aparece na lista de quem não entra`);

    // Dar acesso pela tela.
    await linha.locator('input[type="email"]').fill(EMAIL);
    const resposta = p.waitForResponse((r) => r.url().includes("/api/equipe") && r.request().method() === "POST", {timeout: 20_000}).catch(() => null);
    await linha.getByRole("button", {name: /Dar acesso e convidar/}).click();
    const res = await resposta;
    if (res) console.log(`         API respondeu ${res.status()}: ${(await res.text()).slice(0, 220)}`);
    await dormir(3000);

    const conta = d1(`SELECT id, email, name FROM users WHERE email = '${EMAIL}'`);
    anota(conta.length === 1, `a conta foi criada (${conta[0]?.name ?? "não criou"})`);
    anota(conta[0]?.id === idDoMembro,
      `e com o MESMO id do cadastro, sem duplicar a pessoa (${String(conta[0]?.id).slice(0, 8)} = ${idDoMembro.slice(0, 8)})`);

    const quantos = await p.evaluate(async (nome) => {
      const e = await (await fetch("/api/crm", {credentials: "same-origin"})).json();
      return (e.state?.members ?? []).filter((m) => m.name === nome).length;
    }, NOME);
    anota(quantos === 1, `a pessoa continua uma só na equipe (${quantos})`);

    const convite = d1(`SELECT COUNT(*) AS tem FROM invites WHERE user_id = '${idDoMembro}' AND used_at IS NULL`);
    anota(Number(convite[0]?.tem ?? 0) === 1, "e o convite foi criado, esperando ela definir a senha");

    /* O e-mail é de auditoria (`@nexo.local`): o CRM registra e não entrega,
       que é o que protege a reputação do domínio. */
    const fila = d1(`SELECT estado FROM email_fila WHERE para = '${EMAIL}'`);
    anota(fila[0]?.estado === "teste", `o convite para endereço de auditoria não foi ao Resend (estado "${fila[0]?.estado ?? "nenhum"}")`);

    await p.reload({waitUntil: "domcontentloaded"});
    await p.waitForSelector(".app", {timeout: 60_000});
    await dormir(2500);
    await p.locator('.sidebar .nav-item[title="Equipe"]').click();
    await dormir(2500);
    anota(await p.locator(".acesso-pendentes li").filter({hasText: NOME}).count() === 0,
      "e ela sai da lista de quem não entra");
  } catch (e) {
    anota(false, `ERRO ${e.message.slice(0, 160)}`);
    await p.screenshot({path: "auditoria-celular/liberar-acesso-erro.png"}).catch(() => null);
  } finally {
    if (idDoMembro) {
      d1(`DELETE FROM invites WHERE user_id = '${idDoMembro}'; DELETE FROM sessions WHERE user_id = '${idDoMembro}';
          DELETE FROM users WHERE id = '${idDoMembro}'; DELETE FROM email_fila WHERE para = '${EMAIL}'`);
      const sobrou = d1(`SELECT (SELECT COUNT(*) FROM users WHERE id = '${idDoMembro}') AS conta,
                                (SELECT COUNT(*) FROM email_fila WHERE para = '${EMAIL}') AS fila`);
      console.log(`  limpeza do banco: conta ${sobrou[0]?.conta ?? "?"} · fila ${sobrou[0]?.fila ?? "?"}`);
      // E tira a pessoa do documento.
      const fora = await p.evaluate(async (id) => {
        const e = await (await fetch("/api/crm", {credentials: "same-origin"})).json();
        const m = (e.state?.members ?? []).find((x) => x.id === id);
        if (!m) return "ja nao estava";
        const r = await fetch("/api/crm", {
          method: "POST", credentials: "same-origin", headers: {"content-type": "application/json"},
          body: JSON.stringify({type: "member.save", revision: e.revision, payload: {...m, active: false, name: `${m.name} (apagar)`}}),
        });
        return r.ok ? "desativada" : "nao consegui desativar";
      }, idDoMembro).catch(() => "pagina fechada");
      console.log(`  limpeza do documento: ${fora}`);
    }
    await ctx.close();
    await browser.close();
  }
}, {local: LOCAL});

console.log("");
if (!falhas.length) console.log("dar acesso a quem ja esta na equipe: funciona, e nao duplica a pessoa.");
else {console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`);}
process.exitCode = falhas.length ? 1 : 0;
