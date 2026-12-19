import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const vars = {};
for (const l of readFileSync(".dev.vars","utf8").split(/\r?\n/)) { const m=/^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim()); if(m) vars[m[1]]=m[2].replace(/^["']|["']$/g,""); }
const BASE = "https://nexo-crm.nexoborba.workers.dev";
const b = await chromium.launch();
const p = await (await b.newContext({viewport:{width:1280,height:800},locale:"pt-BR"})).newPage();
await p.goto(BASE+"/",{waitUntil:"domcontentloaded"});
await p.waitForSelector(".boot input, .app",{timeout:45000});
if(!(await p.locator(".app").count())){const c=p.locator(".boot input");await c.nth(0).fill(vars.AUDIT_CLOSER_EMAIL);await c.nth(1).fill(vars.AUDIT_CLOSER_SENHA);await p.getByRole("button",{name:/^\s*entrar/i}).first().click();await p.waitForSelector(".app",{timeout:45000});}
await new Promise(r=>setTimeout(r,1500));
const hoje = new Date(Date.now()-3*3600000).toISOString().slice(0,10);
const dom = new Date(Date.parse(hoje+"T12:00:00Z") - new Date(hoje+"T12:00:00Z").getUTCDay()*86400000).toISOString().slice(0,10);
const sab = new Date(Date.parse(dom+"T12:00:00Z") + 6*86400000).toISOString().slice(0,10);
for (let i=0;i<3;i++) {
  const r = await p.evaluate(async ({dom,sab}) => {
    const t0 = performance.now();
    const res = await fetch(`/api/agenda?de=${dom}&ate=${sab}&tempos=1`, {credentials:"same-origin", cache:"no-store"});
    const j = await res.json();
    return {total: Math.round(performance.now()-t0), tempos: j.tempos, calls:(j.calls||[]).length};
  }, {dom,sab});
  console.log(`rodada ${i+1}: ${r.total}ms no navegador · servidor:`, JSON.stringify(r.tempos));
}
// comparação: a rota que lê o documento inteiro
const crm = await p.evaluate(async () => {
  const t0 = performance.now();
  const res = await fetch("/api/crm?demo=0", {credentials:"same-origin", cache:"no-store"});
  const txt = await res.text();
  return {ms: Math.round(performance.now()-t0), kb: Math.round(txt.length/1024)};
});
console.log(`/api/crm: ${crm.ms}ms, ${crm.kb}kB`);
await b.close();
