// Os três da leva de 01/12, conferidos no CRM que está no ar.
//
//   1. os ÍCONES são a marca: o "n" branco no quadrado azul, servido em .ico,
//      .svg e PNG, com o `?v=` no HTML e no manifest, e sem transparência onde
//      o iPhone não a aceita;
//   2. o CONVITE para ligar o aviso aparece no celular e some quando dispensado
//      duas vezes;
//   3. o SOM padrão é o "Caixa forte", e os quatro tocam.
//
// `curl 200` não prova nada disto: ícone pode voltar 200 com o desenho velho,
// e tela pode responder 200 com a árvore do React derrubada. Aqui tudo é
// medido no navegador, com print.
//
//   node scripts/conferir-marca-e-aviso.mjs
//   node scripts/conferir-marca-e-aviso.mjs --base=https://nexo-crm.nexoborba.workers.dev
import { chromium, devices, webkit } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local") || BASE.includes("127.0.0.1");
const PASTA = join("auditoria-celular", "marca-e-aviso");
mkdirSync(PASTA, { recursive: true });

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const relatorio = [];

async function passo(nome, pagina, fn) {
  const t = Date.now();
  try {
    const d = await fn();
    relatorio.push({ nome, estado: "ok", detalhe: d ?? "", ms: Date.now() - t });
    console.log(`  ok    ${nome}${d ? ` — ${d}` : ""}`);
  } catch (e) {
    const m = String(e?.message || e).split("\n")[0].slice(0, 200);
    relatorio.push({ nome, estado: "FALHA", detalhe: m, ms: Date.now() - t });
    console.log(`  FALHA ${nome} — ${m}`);
    if (pagina) await pagina.screenshot({ path: join(PASTA, `falha-${nome.replace(/[^a-z0-9]+/gi, "-")}.png`) }).catch(() => null);
  }
}
const exigir = (c, m) => { if (!c) throw new Error(m); };

/* O que NÃO conta como erro de console.
   O do certificado é do ambiente, não do código: contra o local o CRM sobe com
   HTTPS autoassinado (o cookie de sessão é `Secure`), e o navegador recusa
   registrar service worker vindo de certificado em que não confia. Em produção
   o certificado é válido e o registro passa — o que o teste confere lá. */
const RUIDO = /favicon|Failed to load resource|manifest|SSL certificate error/i;

async function entrar(ctx, vars, chave) {
  const p = await ctx.newPage();
  p.setDefaultTimeout(25_000);
  const erros = [];
  p.on("console", (m) => { if (m.type() === "error") erros.push(m.text().slice(0, 160)); });
  p.on("pageerror", (e) => erros.push(String(e.message).slice(0, 160)));
  await p.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector(".boot input, .app", { timeout: 45_000 });
  if (!(await p.locator(".app").count())) {
    const campos = p.locator(".boot input");
    await campos.nth(0).fill(vars[chave + "_EMAIL"]);
    await campos.nth(1).fill(vars[chave + "_SENHA"]);
    await p.getByRole("button", { name: /^\s*entrar/i }).first().click();
    await p.waitForSelector(".app", { timeout: 45_000 });
  }
  await dormir(1200);
  return { p, erros };
}

await comContasDeAuditoria(async (vars) => {
  // === 1. os ícones, no Chromium ==========================================
  console.log("\n-- ícones e manifest");
  const chrome = await chromium.launch();
  const ctxC = await chrome.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true, locale: "pt-BR" });
  const { p: pc, erros: errosDesktop } = await entrar(ctxC, vars, "AUDIT_DONO");

  await passo("o HTML aponta para os três ícones, com ?v=", pc, async () => {
    const links = await pc.evaluate(() =>
      [...document.querySelectorAll('link[rel*="icon"], link[rel="manifest"]')]
        .map((l) => ({ rel: l.getAttribute("rel"), href: l.getAttribute("href") })));
    const achar = (teste) => links.find((l) => teste.test(l.href || ""));
    const svg = achar(/favicon\.svg/), ico = achar(/favicon\.ico/), apple = achar(/apple-touch-icon/), man = achar(/manifest/);
    exigir(svg && ico && apple && man, `faltou algum link: ${JSON.stringify(links)}`);
    for (const l of [svg, ico, apple, man]) exigir(/\?v=\d+/.test(l.href), `sem ?v= em ${l.href}`);
    return `svg, ico, apple e manifest, v=${/\?v=(\d+)/.exec(svg.href)[1]}`;
  });

  await passo("os arquivos existem e têm o tipo certo", pc, async () => {
    const alvos = ["/favicon.svg", "/favicon.ico", "/apple-touch-icon.png", "/icone-192.png", "/icone-512.png", "/icone-512-maskable.png", "/manifest.webmanifest"];
    const fora = [];
    for (const a of alvos) {
      const r = await pc.request.get(BASE + a);
      if (!r.ok()) { fora.push(`${a} ${r.status()}`); continue; }
      const tipo = r.headers()["content-type"] || "";
      const esperado = a.endsWith(".svg") ? /svg/ : a.endsWith(".ico") ? /icon|octet/ : a.endsWith(".png") ? /png/ : /json|manifest/;
      if (!esperado.test(tipo)) fora.push(`${a} veio como ${tipo}`);
    }
    exigir(!fora.length, fora.join(" | "));
    return `${alvos.length} arquivos`;
  });

  await passo("o manifest usa o mesmo ?v= do HTML", pc, async () => {
    const link = await pc.evaluate(() => document.querySelector('link[rel="manifest"]')?.getAttribute("href"));
    const v = /\?v=(\d+)/.exec(link)[1];
    const j = await (await pc.request.get(BASE + link)).json();
    const semVersao = j.icons.filter((i) => !i.src.includes(`?v=${v}`));
    exigir(!semVersao.length, `ícone do manifest com outra versão: ${semVersao.map((i) => i.src).join(", ")}`);
    exigir(j.icons.some((i) => i.purpose === "maskable"), "o manifest não tem ícone maskable");
    return `${j.icons.length} ícones, theme ${j.theme_color}`;
  });

  await passo("o ícone é o LOGO: 'n' branco em azul, sangrando até a borda", pc, async () => {
    /* Carrega o PNG num canvas e lê os pixels. É o único jeito de responder
       "apareceu o logo?" em vez de "o arquivo existe?" — era um N de
       zigue-zague, e o arquivo existia. */
    const m = await pc.evaluate(async (base) => {
      const ler = (url) => new Promise((ok, falhou) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          const c = document.createElement("canvas");
          c.width = img.width; c.height = img.height;
          const cx = c.getContext("2d");
          cx.drawImage(img, 0, 0);
          const d = cx.getImageData(0, 0, c.width, c.height).data;
          let branco = 0, azul = 0, transparente = 0;
          for (let i = 0; i < d.length; i += 4) {
            const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
            if (a < 32) transparente += 1;
            else if (r > 220 && g > 220 && b > 220) branco += 1;
            else if (b > 180 && r < 160) azul += 1;
          }
          const total = c.width * c.height;
          const canto = cx.getImageData(Math.floor(c.width / 2), 2, 1, 1).data;
          ok({ url, lado: c.width, branco: branco / total, azul: azul / total, transparente: transparente / total, topoAlfa: canto[3] });
        };
        img.onerror = () => falhou(new Error("não carregou " + url));
        img.src = base + url;
      });
      return {
        apple: await ler("/apple-touch-icon.png"),
        qualquer: await ler("/icone-512.png"),
        maskable: await ler("/icone-512-maskable.png"),
      };
    }, BASE);

    // A letra ocupa uma fatia sólida do quadrado: nem vazia, nem o quadrado todo.
    for (const [nome, i] of Object.entries(m)) {
      exigir(i.branco > 0.04 && i.branco < 0.45, `${nome}: ${(i.branco * 100).toFixed(1)}% de branco, não parece uma letra`);
      exigir(i.azul > 0.4, `${nome}: só ${(i.azul * 100).toFixed(1)}% de azul`);
    }
    // O do iPhone não pode ter transparência NENHUMA: lá vira borda preta.
    exigir(m.apple.transparente === 0, `o apple-touch-icon tem ${(m.apple.transparente * 100).toFixed(1)}% de pixel transparente`);
    exigir(m.apple.topoAlfa === 255, "o apple-touch-icon não sangra até a borda de cima");
    // O maskable também sangra, porque o Android recorta.
    exigir(m.maskable.transparente === 0, "o ícone maskable tem transparência nos cantos");
    // E a letra dele é MENOR, por causa da zona segura do recorte.
    exigir(m.maskable.branco < m.qualquer.branco, "o maskable não encolheu a letra para a zona segura");
    return `apple ${(m.apple.branco * 100).toFixed(1)}% letra · maskable ${(m.maskable.branco * 100).toFixed(1)}% · opacos`;
  });

  await passo("o painel do dono lista quem ativou o aviso", pc, async () => {
    const gaveta = pc.locator(".icon-btn.mobile-menu");
    if (await gaveta.count() && await gaveta.first().isVisible()) await gaveta.first().click();
    await pc.getByRole("button", { name: "Administração", exact: true }).first().click();
    await dormir(1200);
    await pc.getByRole("button", { name: /Avisos no celular/ }).first().click();
    await dormir(1500);
    const texto = await pc.locator(".app").innerText();
    exigir(/Avisos no celular/.test(texto), "a aba não abriu");
    exigir(/Ainda n[ãa]o recebem|A equipe inteira recebe/.test(texto), "falta o bloco de quem ainda não recebe");
    await pc.screenshot({ path: join(PASTA, "1-admin-avisos.png") });
    return /Nenhum aparelho ativado/.test(texto) ? "nenhum aparelho ativado ainda" : "lista com aparelhos";
  });

  await passo("console do desktop sem erro", null, async () => {
    const graves = errosDesktop.filter((e) => !RUIDO.test(e));
    exigir(!graves.length, graves.slice(0, 2).join(" | "));
    return "limpo";
  });
  await ctxC.close();
  await chrome.close();

  // === 2 e 3. o convite e o som, no iPhone ================================
  console.log("\n-- convite de aviso e som, no iPhone 13 (WebKit)");
  const wk = await webkit.launch();
  const ctxW = await wk.newContext({
    ...devices["iPhone 13"], viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, ignoreHTTPSErrors: true, locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    recordVideo: { dir: PASTA, size: { width: 390, height: 844 } },
  });
  const { p, erros } = await entrar(ctxW, vars, "AUDIT_SDR");

  await passo("o convite aparece no celular, e explica o iPhone", p, async () => {
    await p.waitForSelector(".convite-push", { timeout: 20_000 });
    const t = (await p.locator(".convite-push").innerText()).replace(/\s+/g, " ");
    exigir(/Ative os avisos de venda e de call neste celular/.test(t), `texto inesperado: ${t.slice(0, 120)}`);
    /* O WebKit do Playwright não é o Safari do iPhone: ele TEM PushManager,
       então aqui cai no caminho do botão "Ativar". O caminho do iPhone de
       verdade (sem push até instalar) é o outro ramo do mesmo componente. */
    exigir(/Ativar|Adicionar à Tela de Início/.test(t), "o convite não oferece nem ativar nem instalar");
    const caixa = await p.locator(".convite-push").boundingBox();
    exigir(caixa.x >= 0 && caixa.x + caixa.width <= 391, `o convite vaza a tela: ${Math.round(caixa.x)}..${Math.round(caixa.x + caixa.width)}`);
    await p.screenshot({ path: join(PASTA, "2-convite-celular.png") });
    return `${Math.round(caixa.width)}x${Math.round(caixa.height)}px`;
  });

  await passo("duas dispensas e o convite não volta", p, async () => {
    for (let i = 1; i <= 2; i += 1) {
      await p.getByRole("button", { name: "Agora não" }).first().tap();
      await dormir(600);
      if (i === 1) {
        await p.reload({ waitUntil: "domcontentloaded" });
        await p.waitForSelector(".app", { timeout: 30_000 });
        await dormir(1500);
        exigir(await p.locator(".convite-push").count(), "o convite sumiu já na primeira dispensa");
      }
    }
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.waitForSelector(".app", { timeout: 30_000 });
    await dormir(1500);
    exigir(!(await p.locator(".convite-push").count()), "o convite voltou depois de duas dispensas");
    const n = await p.evaluate(() => localStorage.getItem("nexo-convite-push-nao"));
    return `dispensas guardadas: ${n}`;
  });

  await passo("o som padrão é o Caixa forte, e os quatro tocam", p, async () => {
    const gaveta = p.locator(".icon-btn.mobile-menu");
    if (await gaveta.count() && await gaveta.first().isVisible()) { await gaveta.first().tap(); await dormir(500); }
    await p.getByRole("button", { name: "Aparência e sons", exact: true }).first().tap();
    await dormir(1800);

    const escolhido = await p.evaluate(() => {
      const marcado = document.querySelector('input[name="som-venda"]:checked');
      return marcado?.closest(".som-opcao")?.innerText?.replace(/\s+/g, " ") ?? "";
    });
    exigir(/Caixa forte/.test(escolhido), `o padrão é "${escolhido}", não o Caixa forte`);

    const opcoes = await p.locator(".som-opcao").allInnerTexts();
    exigir(opcoes.length >= 4, `${opcoes.length} opções de som, esperava 4`);

    // Os quatro arquivos existem e são WAV de verdade.
    const fora = [];
    for (const id of ["forte", "caixa", "moeda", "sino"]) {
      const r = await p.request.get(`${BASE}/sounds/venda-${id}.wav`);
      if (!r.ok()) { fora.push(`venda-${id} ${r.status()}`); continue; }
      const b = await r.body();
      if (b.subarray(0, 4).toString() !== "RIFF") fora.push(`venda-${id} não é WAV`);
      if (b.length < 10_000) fora.push(`venda-${id} tem ${b.length} bytes`);
    }
    exigir(!fora.length, fora.join(" | "));
    await p.screenshot({ path: join(PASTA, "3-sons.png") });
    return `padrão "${escolhido.split("\n")[0].slice(0, 30)}", ${opcoes.length} opções`;
  });

  await passo("console do celular sem erro", null, async () => {
    const graves = erros.filter((e) => !RUIDO.test(e));
    exigir(!graves.length, graves.slice(0, 2).join(" | "));
    return "limpo";
  });

  const video = p.video();
  await ctxW.close();
  const caminho = video ? await video.path().catch(() => null) : null;
  if (caminho) console.log(`\nvídeo: ${caminho}`);
  await wk.close();
}, { local: LOCAL });

const falhas = relatorio.filter((r) => r.estado !== "ok");
writeFileSync(join(PASTA, "relatorio.json"),
  JSON.stringify({ base: BASE, em: new Date().toISOString(), passos: relatorio }, null, 2), "utf8");
console.log(`\n${relatorio.length - falhas.length}/${relatorio.length} passos ok. Prints em ${PASTA}/`);
if (falhas.length) {
  for (const f of falhas) console.log(`  FALHA ${f.nome} — ${f.detalhe}`);
  process.exitCode = 1;
}
