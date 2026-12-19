import { chromium, devices, webkit } from "playwright";
import { readFileSync } from "node:fs";
const vars = {};
for (const l of readFileSync(".dev.vars","utf8").split(/\r?\n/)) { const m=/^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim()); if(m) vars[m[1]]=m[2].replace(/^["']|["']$/g,""); }
const BASE = process.argv.find(a=>a.startsWith("--base="))?.slice(7) || "https://nexo-crm.nexoborba.workers.dev";
const dormir = ms=>new Promise(r=>setTimeout(r,ms));
for (const ap of [
  {nome:"1440", motor:chromium, perfil:{viewport:{width:1440,height:900}}},
  {nome:"iphone", motor:webkit, perfil:{...devices["iPhone 13"], viewport:{width:390,height:844}}},
]) {
  const b = await ap.motor.launch();
  const ctx = await b.newContext({...ap.perfil, ignoreHTTPSErrors:true, locale:"pt-BR"});
  const p = await ctx.newPage();
  const reqs = [];
  p.on("response", async r => {
    try { const u = new URL(r.url()); const t = r.request().timing(); const corpo = await r.body().catch(()=>null);
      reqs.push({url:u.pathname.slice(0,46), kb:Math.round((corpo?corpo.length:0)/1024), ms: t&&t.responseEnd>0?Math.round(t.responseEnd-t.requestStart):0, tipo:r.request().resourceType()});
    } catch {}
  });
  const t0=Date.now();
  await p.goto(BASE+"/",{waitUntil:"domcontentloaded"});
  const tDom=Date.now()-t0;
  await p.waitForSelector(".boot input, .app",{timeout:60000});
  const tLogin=Date.now()-t0;
  const c=p.locator(".boot input");
  if (await c.count()) {
    await c.nth(0).fill(vars.AUDIT_DONO_EMAIL); await c.nth(1).fill(vars.AUDIT_DONO_SENHA);
    const tAntes=Date.now();
    await p.getByRole("button",{name:/^\s*entrar/i}).first().click();
    await p.waitForSelector(".app",{timeout:60000});
    const tEntrar=Date.now()-tAntes;
    await p.waitForSelector(".metric, .kanban, .panel",{timeout:60000}).catch(()=>null);
    const tConteudo=Date.now()-tAntes;
    console.log(`\n${ap.nome}: html ${tDom}ms · tela de login ${tLogin}ms · POST login→app ${tEntrar}ms · até o conteúdo ${tConteudo}ms`);
  }
  const porTipo = {};
  for (const r of reqs) { porTipo[r.tipo] = porTipo[r.tipo] || {n:0,kb:0,ms:0}; porTipo[r.tipo].n++; porTipo[r.tipo].kb+=r.kb; porTipo[r.tipo].ms=Math.max(porTipo[r.tipo].ms,r.ms); }
  console.log("  por tipo:", Object.entries(porTipo).map(([t,v])=>`${t} ${v.n}× ${v.kb}kB (maior ${v.ms}ms)`).join(" · "));
  console.log("  mais pesadas:", reqs.sort((a,b)=>b.kb-a.kb).slice(0,5).map(r=>`${r.url} ${r.kb}kB/${r.ms}ms`).join(" · "));
  console.log("  mais lentas:", reqs.sort((a,b)=>b.ms-a.ms).slice(0,5).map(r=>`${r.url} ${r.kb}kB/${r.ms}ms`).join(" · "));
  await b.close();
}
