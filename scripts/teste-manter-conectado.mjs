// "Manter conectado neste aparelho", conferido fechando e reabrindo de verdade.
//
//   node scripts/teste-manter-conectado.mjs --base=https://nexo-crm.nexoborba.workers.dev
//
// O teste que importa não é "o cookie veio": é "fechei o app e continuo
// dentro". Por isso cada caso faz login num contexto, SALVA o estado como o
// navegador salvaria (`storageState`), FECHA o contexto e abre outro do zero
// com aquele estado — que é o que acontece quando a pessoa mata o app na
// bandeja e o reabre.
//
// A diferença entre os dois casos é o `Max-Age` do cookie:
//
//   marcado     o cookie é gravado em disco, sobrevive ao fechar e vem no
//               `storageState`. A sessão também é longa no banco (90 dias,
//               deslizante), senão o cookie valeria para uma sessão morta.
//   desmarcado  o cookie é "de sessão": o navegador o descarta ao fechar, e
//               por isso ele NÃO aparece no `storageState`. No banco a sessão
//               ainda vale 12 horas — as duas trancas, porque uma só não
//               basta: sem a do banco um cookie copiado valeria para sempre.
//
// O iPhone instalado é emulado com WebKit e `standalone`, que é onde o Gui
// reclamou de ter de entrar de novo toda hora.
import { webkit, devices } from "playwright";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const falhas = [];
const ok = (t) => console.log(`  ok     ${t}`);
const falha = (t) => { console.log(`  FALHOU ${t}`); falhas.push(t); };

const NOME_COOKIE = "nexo_sessao";

await comContasDeAuditoria(async (vars) => {
  const browser = await webkit.launch();

  const abrir = async (estado) => {
    const ctx = await browser.newContext({
      ...devices["iPhone 13"], viewport: { width: 390, height: 844 },
      ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
      ...(estado ? { storageState: estado } : {}),
    });
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { get: () => true });
      try { localStorage.setItem("nexo-ativacao-vista", "teste"); } catch { /* ok */ }
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(30_000);
    return { ctx, p };
  };

  const entrar = async (p, manter) => {
    await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
    if (await p.locator(".app").count()) return "já estava dentro";
    const campos = p.locator(".boot input");
    await campos.nth(0).fill(vars.AUDIT_DONO_EMAIL);
    await campos.nth(1).fill(vars.AUDIT_DONO_SENHA);

    /* A caixinha nasce MARCADA no celular e no app instalado. Clicar só quando
       o estado atual é diferente do pedido: forçar o clique sempre inverteria
       justamente o padrão que se quer testar. */
    const caixa = p.locator('.boot input[type="checkbox"]');
    if (!(await caixa.count())) throw new Error('a caixinha "manter conectado" não existe na tela');
    const marcada = await caixa.isChecked();
    if (marcada !== manter) await caixa.setChecked(manter);
    await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
    await p.waitForSelector(".app", { timeout: 45_000 });
    return "entrou";
  };

  for (const manter of [true, false]) {
    const caso = manter ? "MARCADO" : "desmarcado";
    console.log(`\n--- "Manter conectado" ${caso} ---`);
    try {
      // 1. Login.
      const um = await abrir(null);
      const padrao = await (async () => {
        await um.p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        await um.p.waitForSelector(".boot input, .app", { timeout: 45_000 });
        const c = um.p.locator('.boot input[type="checkbox"]');
        return (await c.count()) ? c.isChecked() : null;
      })();
      if (manter) {
        anotaPadrao(padrao);
      }
      await entrar(um.p, manter);
      ok(`entrou com a caixinha ${caso}`);

      // 2. O cookie: com `Max-Age` ou de sessão?
      const estado = await um.ctx.storageState();
      const cookie = (estado.cookies || []).find((c) => c.name === NOME_COOKIE);
      const guardado = !!cookie && cookie.expires > 0;
      if (manter) {
        if (guardado) {
          const dias = Math.round((cookie.expires * 1000 - Date.now()) / 86_400_000);
          ok(`o cookie foi gravado em disco, vence em ~${dias} dias`);
        } else falha("o cookie NÃO foi gravado: ele não sobrevive a fechar o app");
      } else {
        if (guardado) falha(`o cookie foi gravado com validade, e devia ser de sessão (vence em ${cookie.expires})`);
        else ok("o cookie é de sessão: o navegador o descarta ao fechar");
      }
      if (cookie) {
        ok(`o cookie é HttpOnly ${cookie.httpOnly}, Secure ${cookie.secure}, SameSite ${cookie.sameSite}`);
        if (!cookie.httpOnly || !cookie.secure) falha("o cookie precisa ser HttpOnly e Secure");
      }

      // 3. FECHA o app.
      await um.ctx.close();

      /* O QUE O NAVEGADOR TERIA GUARDADO, e não o que o Playwright guarda.
         O `storageState()` devolve TODOS os cookies, inclusive os de sessão
         (`expires: -1`), e restaurá-lo os reinjeta — então reabrir com ele
         puro dizia "continuou logado" mesmo no caso desmarcado, que é
         justamente o que não pode acontecer. Fechar o navegador descarta o
         cookie de sessão: é isso que esta linha reproduz. */
      const comoNoDisco = { ...estado, cookies: (estado.cookies || []).filter((c) => c.expires > 0) };

      // 4. Abre de novo, com o que sobreviveu.
      const dois = await abrir(comoNoDisco);
      await dois.p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await dois.p.waitForSelector(".boot input, .app", { timeout: 45_000 });
      await dormir(1500);
      const dentro = (await dois.p.locator(".app").count()) > 0;
      if (manter) {
        if (dentro) ok("fechou e reabriu: CONTINUA LOGADO");
        else falha("fechou e reabriu: caiu no login, e devia continuar dentro");
      } else {
        if (!dentro) ok("fechou e reabriu: pede login de novo, como deve");
        else falha("fechou e reabriu: continuou logado, e NÃO devia");
      }
      await dois.ctx.close();
    } catch (e) {
      falha(`${caso}: quebrou — ${e.message}`);
    }
  }

  /* "Sair de todos os aparelhos" derruba a sessão longa: é a tranca que faz o
     "manter conectado" não ser um cheque em branco. */
  console.log("\n--- Sair de todos os aparelhos ---");
  try {
    const um = await abrir(null);
    await entrar(um.p, true);
    const estado = await um.ctx.storageState();
    const r = await um.p.evaluate(async () => {
      const resp = await fetch("/api/auth", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "sair-de-tudo" }),
      });
      return resp.status;
    });
    ok(`a rota respondeu ${r}`);
    await um.ctx.close();

    // O cookie guardado continua no disco, mas a sessão dele morreu no banco.
    const dois = await abrir(estado);
    await dois.p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await dois.p.waitForSelector(".boot input, .app", { timeout: 45_000 });
    await dormir(1200);
    if ((await dois.p.locator(".app").count()) > 0) falha("depois de sair de todos os aparelhos, o cookie antigo ainda entra");
    else ok("o cookie antigo não entra mais: a sessão longa foi derrubada");
    await dois.ctx.close();
  } catch (e) {
    falha(`sair de tudo: quebrou — ${e.message}`);
  }

  await browser.close();
});

function anotaPadrao(marcada) {
  if (marcada === true) ok("no app instalado a caixinha já vem marcada");
  else if (marcada === false) falha("no app instalado a caixinha devia vir marcada");
}

console.log("");
if (falhas.length) { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); process.exitCode = 1; }
else console.log("Tudo certo.");
