// Varredura de sobreposição: quem está desenhado em cima de quem.
//
// O Gui reclamou de três coisas no mesmo print (o botão de expandir em cima do
// logo, um X que não devia existir no PC, o "Sair" cortado) e nenhuma delas
// aparece em teste de clique: a tela funciona, ela só está feia. Olhar print a
// print não escala para 21 telas × 4 larguras × 6 estados.
//
// Então a conta é feita no navegador, em dois testes:
//
//   SOBREPOSTO  o elemento está visível, mas em algum ponto dentro dele quem
//               responde ao `elementFromPoint` é outro elemento que não é nem
//               pai nem filho dele. Alguém está na frente.
//   CORTADO     o elemento recorta o próprio conteúdo (`overflow: hidden`) sem
//               reticências, então o texto termina no meio.
//
// O que NÃO conta como defeito: modal, gaveta, popover e toast cobrindo o
// conteúdo de trás — é para isso que eles existem. A regra que separa os dois
// casos é a CAMADA: se quem está na frente mora dentro de um elemento
// posicionado com `z-index >= 10` que NÃO contém a vítima, a sobreposição é
// proposital. Se os dois moram na mesma camada, é defeito.
//
//   node scripts/varrer-sobreposicao.mjs --base=https://...
import {chromium, devices, webkit} from "playwright";
import {mkdirSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {comContasDeAuditoria} from "./com-auditoria.mjs";

const arg = (n, d) => {const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d;};
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local");
const SO = arg("largura", "");
const PASTA = join("auditoria-celular", "sobreposicao");
mkdirSync(PASTA, {recursive: true});
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/* Roda dentro da página. Devolve a lista de achados do estado atual. */
const DETECTOR = () => {
  const ALVOS = 'a,button,input,select,textarea,summary,[role="button"],[role="tab"],label';
  const TEXTOS = "h1,h2,h3,h4,b,strong,small,p,td,th,li,time,dt,dd";
  const vw = window.innerWidth, vh = window.innerHeight;

  /* O que de fato aparece: o elemento pode ter retângulo e estar FORA da
     caixa de rolagem que o contém. Era a maior fonte de falso positivo aqui:
     item do menu rolado para fora do `.nav-scroll` tem retangulo embaixo, em
     cima do "Sair", e o `elementFromPoint` respondia "Sair" -- sobreposição
     que ninguém nunca viu, porque o item estava recortado. */
  const recortes = (el) => {
    const caixas = [];
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/hidden|clip|auto|scroll/.test(cs.overflowX + cs.overflowY)) caixas.push(p.getBoundingClientRect());
    }
    return caixas;
  };
  const dentroDosRecortes = (x, y, caixas) =>
    caixas.every((c) => x >= c.left - 1 && x <= c.right + 1 && y >= c.top - 1 && y <= c.bottom + 1);

  /* Opacidade acumulada: elemento transparente de propósito (o `select` do
     seletor de operação, o botão de expandir sobre o logo) intercepta o
     clique mas não está DESENHADO em cima de nada. Quem cobre sem pintar não
     entra na lista; quem cobre pintando, entra. */
  const pintado = (el) => {
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return false;
    }
    return true;
  };

  /* A camada de um elemento: o ancestral posicionado mais próximo que se
     levanta do resto (z-index >= 10). Modal, gaveta e popover têm uma; texto
     de conteúdo, nenhuma. */
  const camada = (n) => {
    for (let p = n; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      const z = parseInt(cs.zIndex, 10);
      /* `sticky` é, por construção, feito para passar por cima do que rola
         junto: o canto "GMT-3" da Agenda cobrindo o rótulo das 06:00 que
         subiu é o comportamento desejado, não defeito. */
      if (cs.position === "sticky" && Number.isFinite(z) && z >= 1) return p;
      if (cs.position !== "static" && Number.isFinite(z) && z >= 10) return p;
    }
    return null;
  };

  const visivel = (el) => {
    if (el.closest("[inert]")) return false;
    if (el.checkVisibility && !el.checkVisibility({opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true})) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) return false;
    /* Fora da janela não está sobreposto, está fora da janela. */
    if (r.bottom < 2 || r.top > vh - 2 || r.right < 2 || r.left > vw - 2) return false;
    /* E fora da caixa de rolagem que o contém também não está na tela. */
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (!dentroDosRecortes(cx, cy, recortes(el))) return false;
    return true;
  };

  /* O que o elemento tem de DESENHADO dentro dele: retângulo dos seus nós de
     texto e das suas folhas pintadas. Caixa que não pinta nada não pode ser
     "coberta": no trilho, o logo sai de cena (opacidade 0) e a seta de
     expandir ocupa o lugar dele dentro da mesma caixa -- é a troca, não uma
     sobreposição. Se o logo voltasse a aparecer junto com a seta, o retângulo
     dele cruzaria o da seta e o achado voltaria. */
  const conteudoPintado = (el) => {
    const caixas = [];
    const faixa = document.createRange();
    for (const n of el.childNodes)
      if (n.nodeType === 3 && n.textContent.trim()) {
        faixa.selectNodeContents(n);
        caixas.push(...faixa.getClientRects());
      }
    for (const d of el.querySelectorAll("*")) {
      if (d.children.length || !pintado(d)) continue;
      const rr = d.getBoundingClientRect();
      if (rr.width > 1 && rr.height > 1) caixas.push(rr);
    }
    return caixas;
  };
  const cruza = (a, b) => a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2;

  const nome = (el) => {
    if (!el) return "?";
    const cls = el.className && typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    const txt = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 34);
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${txt ? ` "${txt}"` : ""}`;
  };

  const achados = [];
  const candidatos = new Set([...document.querySelectorAll(ALVOS)].filter(visivel));
  for (const el of document.querySelectorAll(TEXTOS)) {
    if (!el.textContent.trim()) continue;
    if ([...el.children].some((c) => c.textContent.trim())) continue; // só a folha que tem o texto
    if (visivel(el)) candidatos.add(el);
  }

  for (const el of candidatos) {
    const r = el.getBoundingClientRect();
    /* Cinco pontos: o centro e quatro dentro das bordas. Um ponto só não vê o
       canto coberto, que é exatamente o caso do logo com a seta em cima. */
    const pontos = [[.5, .5], [.18, .5], [.82, .5], [.5, .22], [.5, .78]];
    const caixas = recortes(el);
    for (const [fx, fy] of pontos) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < 1 || y < 1 || x > vw - 1 || y > vh - 1) continue;
      if (!dentroDosRecortes(x, y, caixas)) continue;
      const topo = document.elementFromPoint(x, y);
      if (!topo || topo === el || el.contains(topo) || topo.contains(el)) continue;
      if (!pintado(topo)) continue;
      const c = camada(topo);
      if (c && !c.contains(el)) break; // overlay legítimo cobrindo o fundo
      if (topo === document.documentElement || topo === document.body) continue;
      const rt = topo.getBoundingClientRect();
      const meu = conteudoPintado(el);
      /* Campo, imagem e ícone pintam a si mesmos e não têm filho nenhum: aí a
         caixa deles é o conteúdo. Caixa COM filhos e sem nada pintado dentro
         não esconde nada de ninguém. */
      if (!meu.length && !el.children.length) meu.push(r);
      if (!meu.some((k) => cruza(k, rt))) continue;
      achados.push({
        tipo: "sobreposto", alvo: nome(el), culpado: nome(topo),
        caixa: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      });
      break;
    }
  }

  /* Texto cortado tem de ser medido NO TEXTO. `scrollWidth` conta qualquer
     coisa que transborde, inclusive enfeite: os cartões de número do
     Follow-up têm um círculo desfocado proposital saindo 20px pela direita, e
     o `overflow: hidden` está ali justamente para recortá-lo. Quem responde
     "o texto termina no meio" é o retângulo dos nós de texto, que o
     `Range` entrega sem recorte. */
  const faixa = document.createRange();
  for (const el of candidatos) {
    const cs = getComputedStyle(el);
    if (!/hidden|clip/.test(cs.overflowX + cs.overflowY)) continue;
    if (/auto|scroll/.test(cs.overflowY + cs.overflowX)) continue;
    if (cs.textOverflow === "ellipsis") continue; // corte com reticências é intencional
    const r = el.getBoundingClientRect();
    let sobra = 0;
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      faixa.selectNodeContents(n);
      for (const t of faixa.getClientRects())
        sobra = Math.max(sobra, Math.round(t.right - r.right), Math.round(r.left - t.left), Math.round(t.bottom - r.bottom));
    }
    if (sobra > 1)
      achados.push({tipo: "cortado", alvo: nome(el), culpado: `${sobra}px de texto fora da caixa`, caixa: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]});
  }
  return achados;
};

const TELAS = [
  {nome: "1920", motor: chromium, perfil: {viewport: {width: 1920, height: 947}}, pc: true},
  {nome: "1440", motor: chromium, perfil: {viewport: {width: 1440, height: 900}}, pc: true},
  {nome: "768", motor: chromium, perfil: {viewport: {width: 768, height: 1024}}, pc: false},
  {nome: "390", motor: webkit, perfil: {...devices["iPhone 13"], viewport: {width: 390, height: 844}}, pc: false},
];

const relatorio = [];
await comContasDeAuditoria(async (vars) => {
  for (const t of TELAS.filter((x) => !SO || x.nome === SO)) {
    const browser = await t.motor.launch();
    const ctx = await browser.newContext({...t.perfil, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo"});
    const p = await ctx.newPage();
    p.setDefaultTimeout(30_000);
    console.log(`\n=== ${t.nome} ===`);

    const olhar = async (estado) => {
      await dormir(700);
      const achados = await p.evaluate(DETECTOR);
      for (const a of achados) relatorio.push({largura: t.nome, estado, ...a});
      console.log(`  ${estado}: ${achados.length ? `${achados.length} achado(s)` : "limpo"}`);
      for (const a of achados) console.log(`      ${a.tipo}: ${a.alvo}  <-  ${a.culpado}`);
      if (achados.length) await p.screenshot({path: join(PASTA, `${t.nome}-${estado.replace(/[^a-z0-9]+/gi, "-")}.png`)}).catch(() => null);
      return achados.length;
    };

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

      /* Todas as telas do menu, uma a uma. No celular cada troca passa pela
         gaveta, que é o caminho real de quem usa. */
      const abrirMenu = async () => {
        if (t.pc) return;
        await p.locator(".topbar .mobile-menu").click();
        await dormir(500);
      };
      await abrirMenu();
      const quantos = await p.locator(".sidebar .nav-item").count();
      const nomes = [];
      for (let i = 0; i < quantos; i++) nomes.push((await p.locator(".sidebar .nav-item").nth(i).getAttribute("title")) || `item ${i}`);
      if (!t.pc) {await p.keyboard.press("Escape"); await dormir(500);}

      for (let i = 0; i < quantos; i++) {
        await abrirMenu();
        const item = p.locator(".sidebar .nav-item").nth(i);
        if (!(await item.count())) continue;
        await item.click().catch(() => null);
        await dormir(1400);
        await olhar(`tela ${nomes[i]}`);
      }

      // Estados do menu.
      await p.locator(".sidebar .nav-item").first().click().catch(() => null);
      await dormir(1200);
      if (t.pc) {
        await olhar("menu aberto");
        await p.locator(".sidebar-collapse").click();
        await dormir(700);
        await olhar("menu recolhido");
        await p.locator(".sidebar .nav-item").nth(2).hover();
        await olhar("trilho com tooltip");
        await p.locator(".sidebar-collapse").hover();
        await olhar("trilho com o logo em hover");
        await p.locator(".sidebar-collapse").click();
        await dormir(700);
      } else {
        await p.locator(".topbar .mobile-menu").click();
        await dormir(700);
        await olhar("gaveta aberta");
        await p.keyboard.press("Escape");
        await dormir(600);
      }

      // Popovers e modais.
      const perfil = p.locator(".topbar .menu-perfil-botao, .topbar .avatar").first();
      if (await perfil.count()) {
        await perfil.click().catch(() => null);
        await olhar("menu do perfil");
        await p.keyboard.press("Escape");
        await dormir(400);
      }
      const sino = p.locator(".notification-wrap .bell");
      if (await sino.count()) {
        await sino.click().catch(() => null);
        await olhar("central de atenção");
        await sino.click().catch(() => null);
        await dormir(400);
      }
      /* A Agenda tem duas camadas próprias: o histórico e o cartão de um
         horário já liberado (que é onde mora a pergunta antes de apagar). */
      const irAgenda = async () => {
        if (!t.pc) {await p.locator(".topbar .mobile-menu").click(); await dormir(500);}
        const item = p.locator('.sidebar .nav-item[title="Agenda"]');
        if (!(await item.count())) return false;
        await item.click();
        await dormir(1800);
        return true;
      };
      if (await irAgenda()) {
        const hist = p.locator(".cal-hist-abrir");
        if (await hist.count()) {
          await hist.click().catch(() => null);
          await p.waitForSelector(".cal-hist-lista > article, .cal-hist-vazio", {timeout: 15_000}).catch(() => null);
          await olhar("histórico da agenda");
          await p.keyboard.press("Escape");
          await dormir(500);
        }
        const bloco = p.locator(".cal-faixa, .cal-bloco").first();
        if (await bloco.count()) {
          await bloco.click({position: {x: 6, y: 6}}).catch(() => null);
          await dormir(800);
          if (await p.locator(".cal-cartao").count()) {
            await olhar("cartão de horário liberado");
            const remover = p.locator(".cal-cartao-pe .btn").last();
            if (await remover.count()) {
              await remover.click().catch(() => null);
              await dormir(600);
              if (await p.locator(".cal-cartao-confirma").count()) await olhar("pergunta antes de apagar");
            }
          }
          await p.keyboard.press("Escape");
          await dormir(500);
        }
      }

      const criar = p.getByRole("button", {name: /criar tarefa/i}).first();
      if (await criar.count()) {
        await criar.click().catch(() => null);
        await dormir(900);
        await olhar("modal de tarefa");
        await p.keyboard.press("Escape");
        await dormir(500);
      }

      /* O toast só aparece depois de uma ação que grava, e esta varredura não
         grava nada: o aviso é montado com o mesmo markup da interface só para
         medir onde ele cai. */
      await p.evaluate(() => {
        const d = document.createElement("div");
        d.className = "toast";
        d.innerHTML = "<span>Horário liberado das 14:00 às 15:00</span><button class='text-btn'>Desfazer</button>";
        document.querySelector(".app")?.appendChild(d);
      });
      await olhar("toast (markup montado para medir)");
      await p.evaluate(() => document.querySelector(".app > .toast")?.remove());
    } catch (e) {
      console.log(`  ERRO ${e.message.slice(0, 160)}`);
      relatorio.push({largura: t.nome, estado: "erro", tipo: "erro", alvo: e.message.slice(0, 160), culpado: ""});
      await p.screenshot({path: join(PASTA, `${t.nome}-erro.png`)}).catch(() => null);
    }
    await ctx.close();
    await browser.close();
  }
}, {local: LOCAL});

writeFileSync(join(PASTA, "achados.json"), JSON.stringify(relatorio, null, 2));
console.log(`\n${relatorio.length} achado(s) no total. Detalhe em ${join(PASTA, "achados.json")}`);
const porPar = new Map();
for (const a of relatorio) {
  const k = `${a.tipo} | ${a.alvo} | ${a.culpado}`;
  porPar.set(k, [...(porPar.get(k) || []), `${a.largura}/${a.estado}`]);
}
for (const [k, onde] of [...porPar].sort((a, b) => b[1].length - a[1].length))
  console.log(`  ${onde.length}x  ${k}\n        ${onde.slice(0, 6).join(", ")}${onde.length > 6 ? ` e mais ${onde.length - 6}` : ""}`);
process.exitCode = relatorio.length ? 1 : 0;
