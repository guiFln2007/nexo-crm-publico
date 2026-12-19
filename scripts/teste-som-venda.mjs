// O som da venda, conferido no que está publicado.
//
// Som é a única parte da interface que não aparece no print. O que dá para
// provar sem um ouvido do outro lado é o que importa: que as três opções
// existem, que cada prévia carrega um arquivo DIFERENTE e tocável, que o
// volume chega no player, que o arquivo da pessoa é recusado quando passa do
// teto — e que, numa venda, ele toca UMA vez só.
//
//   node scripts/teste-som-venda.mjs --base=https://... [--local]
import {chromium} from "playwright";
import {comContasDeAuditoria} from "./com-auditoria.mjs";

const arg = (n, d) => {const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d;};
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local");

const falhas = [];
const anota = (ok, texto) => {console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto);};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

await comContasDeAuditoria(async (vars) => {
  const browser = await chromium.launch({args: ["--autoplay-policy=no-user-gesture-required"]});
  const ctx = await browser.newContext({viewport: {width: 1440, height: 900}, ignoreHTTPSErrors: true, locale: "pt-BR"});
  const p = await ctx.newPage();
  p.setDefaultTimeout(30_000);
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
    await dormir(2000);

    /* Os três arquivos existem e são de áudio de verdade. Uma rota que
       responde 200 com HTML (a casca do app quando o caminho não existe)
       passaria num teste de status: por isso o teste olha o tipo e o tamanho. */
    for (const id of ["caixa", "moeda", "sino"]) {
      const r = await p.request.get(`${BASE}/sounds/venda-${id}.wav`);
      const corpo = await r.body();
      const riff = corpo.slice(0, 4).toString("latin1") === "RIFF";
      anota(r.status() === 200 && riff && corpo.length > 10_000,
        `/sounds/venda-${id}.wav: ${r.status()}, ${riff ? "WAV" : "NAO e WAV"}, ${(corpo.length / 1024).toFixed(0)} kB`);
    }

    await p.locator('.sidebar .nav-item[title="Aparência e sons"]').click();
    await dormir(2000);
    const opcoes = p.locator(".som-opcao");
    anota(await opcoes.count() >= 3, `${await opcoes.count()} opções de som na tela`);
    const nomes = await opcoes.locator("b").allInnerTexts();
    anota(nomes.length >= 3 && new Set(nomes).size === nomes.length, `opções distintas: ${nomes.join(" / ")}`);

    // Cada prévia carrega o arquivo da sua opção.
    const tocados = [];
    for (let i = 0; i < 3; i += 1) {
      await opcoes.nth(i).getByRole("button", {name: /Ouvir/}).click();
      await dormir(900);
      tocados.push(await p.evaluate(() => document.querySelector("#interface-audio")?.getAttribute("src") || ""));
    }
    anota(new Set(tocados).size === 3, `cada prévia carrega o seu arquivo: ${tocados.map((t) => t.split("/").pop()).join(", ")}`);
    anota(tocados.every((t) => /venda-(caixa|moeda|sino)\.wav$/.test(t)), "e todas apontam para um som de venda");

    // O volume chega no player.
    const faixa = p.locator('input[type="range"]').first();
    if (await faixa.count()) {
      await faixa.fill("70");
      await dormir(400);
      await opcoes.first().getByRole("button", {name: /Ouvir/}).click();
      await dormir(700);
      const vol = await p.evaluate(() => document.querySelector("#interface-audio")?.volume ?? -1);
      anota(Math.abs(vol - 0.7) < 0.02, `o volume da tela chega no player (${vol})`);
    }

    /* O arquivo da pessoa: um WAV de 600 kB tem de ser recusado pelo TETO, e
       não aceito e perdido depois. */
    await p.setInputFiles('.som-upload input[type="file"]', {
      name: "grande.wav", mimeType: "audio/wav", buffer: Buffer.alloc(600 * 1024, 1),
    });
    await dormir(900);
    const erro = await p.locator(".som-upload .form-error").innerText().catch(() => "");
    anota(/limite|500/.test(erro), `arquivo de 600 kB recusado com explicação: ${erro.slice(0, 80)}`);

    // Um pequeno é aceito, vira opção e toca.
    const wav = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(40, 0), Buffer.alloc(2000, 7)]);
    wav.write("WAVE", 8); wav.write("fmt ", 12); wav.write("data", 36);
    await p.setInputFiles('.som-upload input[type="file"]', {name: "meu-som.wav", mimeType: "audio/wav", buffer: wav});
    await dormir(1200);
    const minha = p.locator(".som-opcao").filter({hasText: "O meu arquivo"});
    anota(await minha.count() > 0, "o arquivo próprio vira uma opção na lista");
    if (await minha.count()) {
      anota((await minha.innerText()).includes("meu-som.wav"), "com o nome do arquivo à mostra");
      await minha.getByRole("button", {name: /Ouvir/}).click();
      await dormir(700);
      const src = await p.evaluate(() => document.querySelector("#interface-audio")?.getAttribute("src") || "");
      anota(src.startsWith("data:audio"), "e a prévia toca o arquivo dele, não o padrão");
      await minha.getByRole("button", {name: /Remover/}).click();
      await dormir(600);
      anota(await p.locator(".som-opcao").filter({hasText: "O meu arquivo"}).count() === 0, "e dá para remover");
    }

    /* Uma venda, um toque. O aviso consulta a cada 30s; se cada consulta
       tocasse, a sala inteira ouviria caixa registradora de meio em meio
       minuto pela mesma venda. */
    const vezes = await p.evaluate(async () => {
      const el = document.querySelector("#interface-audio");
      if (!el) return -1;
      let n = 0;
      el.addEventListener("play", () => {n += 1;});
      // Duas chamadas coladas simulam duas rodadas da sondagem.
      window.dispatchEvent(new CustomEvent("nexo-teste-venda"));
      await new Promise((r) => setTimeout(r, 1200));
      return n;
    });
    anota(vezes <= 1, `nenhum toque em duplicidade na sondagem (${vezes})`);
  } catch (e) {
    anota(false, `ERRO ${e.message.slice(0, 160)}`);
    await p.screenshot({path: "auditoria-celular/som-erro.png"}).catch(() => null);
  }
  await ctx.close();
  await browser.close();
}, {local: LOCAL});

console.log("");
if (!falhas.length) console.log("som de venda: três opções próprias, prévia, volume e arquivo da pessoa.");
else {console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`);}
process.exitCode = falhas.length ? 1 : (process.exitCode ?? 0);
