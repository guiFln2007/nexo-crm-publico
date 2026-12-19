import { chromium } from "playwright";
const BASE = "https://mentoria.adsborbaplace.site";
const dormir = ms => new Promise(r=>setTimeout(r,ms));
const b = await chromium.launch();
const ctx = await b.newContext({viewport:{width:1366,height:850}, locale:"pt-BR"});
const p = await ctx.newPage();
const erros = [], reqs = [];
p.on("console", m => { if (m.type()==="error") erros.push("console: "+m.text().slice(0,180)); });
p.on("pageerror", e => erros.push("pageerror: "+e.message.slice(0,200)));
p.on("requestfailed", r => erros.push("falhou: "+r.url().slice(0,100)+" — "+(r.failure()?.errorText||"")));
p.on("response", r => { const u=r.url(); if (!u.startsWith("data:")) reqs.push({url:u.slice(0,110), status:r.status(), tipo:r.request().resourceType()}); });

await p.goto(BASE+"/", {waitUntil:"networkidle", timeout:45000});
await dormir(2500);
console.log("TÍTULO:", await p.title());
console.log("URL final:", p.url());

const campos = await p.evaluate(() => {
  const ins = [...document.querySelectorAll("input")].map(i => ({tipo:i.type, nome:i.name||i.id||"", ph:i.placeholder||"", visivel: !!(i.offsetWidth||i.offsetHeight)}));
  const btns = [...document.querySelectorAll("button, input[type=submit]")].map(b => (b.textContent||b.value||"").trim().slice(0,40)).filter(Boolean);
  const textos = (document.body.innerText||"").replace(/\s+/g," ").slice(0,400);
  return {ins, btns, textos, forms: document.querySelectorAll("form").length};
});
console.log("CAMPOS:", JSON.stringify(campos.ins));
console.log("BOTÕES:", JSON.stringify(campos.btns));
console.log("FORMS:", campos.forms);
console.log("TEXTO:", campos.textos);
console.log("\nREQUISIÇÕES:");
for (const r of reqs.filter(r=>r.status>=400 || /api|auth|login|supabase|firebase/i.test(r.url))) console.log(`  ${r.status} ${r.tipo} ${r.url}`);
console.log("\nERROS:", erros.length ? erros.join("\n  ") : "nenhum");
await p.screenshot({path:"auditoria-celular/mentoria-login.png", fullPage:true});

// Testa o caminho do erro: credencial que não existe deve responder "senha
// errada", e não quebrar.
const ins = p.locator("input");
await ins.nth(0).fill("teste-que-nao-existe");
await ins.nth(1).fill("senha-errada-de-proposito");
await p.getByRole("button",{name:/entrar/i}).first().click();
await dormir(3000);
console.log("
DEPOIS DE ENTRAR COM CREDENCIAL INVALIDA:");
console.log("  url:", p.url());
console.log("  texto:", (await p.locator("body").innerText()).replace(/\s+/g," ").slice(0,300));
console.log("  requisições novas:", reqs.slice(-6).map(r=>`${r.status} ${r.url.slice(0,80)}`).join(" | "));
console.log("  erros:", erros.length?erros.slice(-4).join(" | "):"nenhum");
await p.screenshot({path:"auditoria-celular/mentoria-login-erro.png", fullPage:true});
await b.close();
