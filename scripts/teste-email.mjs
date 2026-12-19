// O sistema de e-mail visto de fora, no que está publicado.
//
// Os testes de unidade provam a lógica da fila com um banco de mentira. Este
// aqui prova as duas coisas que só aparecem no ar: que a tela de Integrações
// diz a verdade sobre o estado do envio, e que o gate está no lugar — a lista
// de e-mails mostra para quem o CRM escreveu, e isso não é de todo mundo.
//
//   node scripts/teste-email.mjs --base=https://... [--local]
import {chromium} from "playwright";
import {comContasDeAuditoria} from "./com-auditoria.mjs";

const arg = (n, d) => {const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d;};
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local");

const falhas = [];
const anota = (ok, texto) => {console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto);};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function entrar(p, email, senha) {
  await p.goto(BASE + "/", {waitUntil: "domcontentloaded"});
  await p.waitForSelector(".boot input, .app", {timeout: 60_000});
  if (await p.locator(".app").count()) return;
  const c = p.locator(".boot input");
  await c.nth(0).fill(email);
  await c.nth(1).fill(senha);
  await p.getByRole("button", {name: /^\s*entrar/i}).first().click();
  await p.waitForSelector(".app", {timeout: 60_000});
  await dormir(2000);
}

await comContasDeAuditoria(async (vars) => {
  const browser = await chromium.launch();

  // --- o dono: vê o painel e o estado de verdade --------------------------
  const ctx = await browser.newContext({viewport: {width: 1440, height: 900}, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo"});
  const p = await ctx.newPage();
  p.setDefaultTimeout(30_000);
  try {
    await entrar(p, vars.AUDIT_DONO_EMAIL, vars.AUDIT_DONO_SENHA);

    const estado = await p.request.get(BASE + "/api/email").then(async (r) => ({status: r.status(), ...(await r.json())}));
    anota(estado.status === 200, `o dono lê o estado do e-mail (HTTP ${estado.status})`);
    anota(typeof estado.temChave === "boolean", `diz se a chave existe: ${estado.temChave}`);
    anota(typeof estado.remetente === "string" && estado.remetente.includes("@"), `remetente: ${estado.remetente}`);
    anota(Number.isInteger(estado.pendentes), `fila: ${estado.enviados} enviado(s), ${estado.pendentes} esperando, ${estado.desistidos} desistiu/desistiram`);

    /* Sem chave, o botão de teste tem de RECUSAR com explicação, e não
       enfileirar em silêncio: o que a pessoa quer saber é se chega. */
    const teste = await p.request.post(BASE + "/api/email", {data: {acao: "teste"}, headers: {origin: BASE}})
      .then(async (r) => ({status: r.status(), ...(await r.json())}));
    if (estado.temChave) {
      /* A conta de auditoria usa `@nexo.local`, que não existe: com a chave
         ligada, mandar de verdade para ela viraria bounce. O CRM barra esse
         endereço antes do Resend, e é ISSO que o teste cobra aqui. */
      anota(teste.status === 200 && teste.ok, `o botão de teste respondeu ok (destino ${teste.para || "?"})`);
      anota(/endereço de teste/.test(teste.aviso || ""), `e avisa que não foi entregue: ${String(teste.aviso || "").slice(0, 70)}`);
      const ultimo = (await p.request.get(BASE + "/api/email").then((r) => r.json()))?.recentes?.[0];
      anota(ultimo?.estado === "teste",
        `e o envio para endereço de auditoria ficou registrado sem ir ao Resend (estado "${ultimo?.estado}")`);
    } else {
      anota(teste.status === 409 && /RESEND_API_KEY/.test(teste.error || ""),
        `sem chave, o teste recusa e explica: ${String(teste.error).slice(0, 90)}`);
    }

    /* A tela: Integrações, cartão do Resend, painel dentro. A navegação é
       pelo menu, e não pelo endereço: o CRM é uma tela só e a página não
       sai do hash. */
    await p.locator('.sidebar .nav-item[title="Integrações"]').click();
    await p.waitForSelector(".int-grade .int-card", { timeout: 30_000 }).catch(() => null);
    await dormir(800);
    await p.waitForSelector(".int-grade .int-card, .empty, .form-error", {timeout: 25_000}).catch(() => null);
    const cartao = p.locator(".int-card", {hasText: "Resend"}).first();
    const quantos = await p.locator(".int-card").count();
    anota(await cartao.count() > 0,
      `o cartão do Resend aparece em Integrações (${quantos} cartão(ões) na tela`
      + (quantos ? "" : `; a tela diz: ${(await p.locator("main").innerText().catch(() => "?")).slice(0, 140)}`) + ")");
    if (await cartao.count()) {
      await cartao.locator(".int-config").click();
      await p.waitForSelector(".email-painel, .form-error", {timeout: 20_000}).catch(() => null);
      anota(await p.locator(".email-painel").count() > 0, "o painel de e-mail abre dentro do cartão");
      const texto = await p.locator(".email-painel").innerText().catch(() => "");
      /* `innerText` devolve o texto COMO ELE APARECE, e o rótulo tem
         `text-transform: uppercase` — daí o `i`. */
      anota(/remetente/i.test(texto) && /na fila/i.test(texto) && /último envio/i.test(texto),
        "mostra o remetente, a fila e o último envio");
      anota(/e-mail de teste/i.test(texto), "tem o botão de enviar e-mail de teste");
      if (!estado.temChave) anota(/RESEND_API_KEY/.test(texto), "e diz, em português, o que falta para o e-mail sair");
    }
  } catch (e) {
    anota(false, `dono: ERRO ${e.message.slice(0, 160)}`);
    await p.screenshot({path: "auditoria-celular/email-erro.png"}).catch(() => null);
  }
  await ctx.close();

  // --- o closer: não vê para quem o CRM escreveu --------------------------
  const ctx2 = await browser.newContext({viewport: {width: 1440, height: 900}, ignoreHTTPSErrors: true, locale: "pt-BR"});
  const p2 = await ctx2.newPage();
  try {
    await entrar(p2, vars.AUDIT_CLOSER_EMAIL, vars.AUDIT_CLOSER_SENHA);
    const r = await p2.request.get(BASE + "/api/email");
    anota(r.status() === 403, `o closer é recusado no painel de e-mail (HTTP ${r.status()})`);
    const t = await p2.request.post(BASE + "/api/email", {data: {acao: "teste"}, headers: {origin: BASE}});
    anota(t.status() === 403, `e também no botão de teste (HTTP ${t.status()})`);
  } catch (e) {
    anota(false, `closer: ERRO ${e.message.slice(0, 160)}`);
  }
  await ctx2.close();
  await browser.close();
}, {local: LOCAL});

console.log("");
if (!falhas.length) console.log("o painel de e-mail diz a verdade, e só quem pode vê.");
else {console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`);}
process.exitCode = falhas.length ? 1 : (process.exitCode ?? 0);
