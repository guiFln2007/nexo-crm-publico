// Auditoria de layout no celular, com aparelho emulado e print de verdade.
//
// A auditoria de 20/11 foi só medição de DOM, porque o print travou, e não
// bastou: medir diz QUE estourou, o print mostra COMO está errado. Aqui as
// duas coisas acontecem na mesma passada, em dois motores diferentes, porque
// o Safari do iPhone e o Chrome do Android erram em lugares distintos — o
// WebKit é o que dá zoom no campo e o que trata `100dvh` de outro jeito.
//
//   node scripts/auditoria-celular.mjs                      local (127.0.0.1:5173)
//   node scripts/auditoria-celular.mjs --base=https://...   publicado
//   node scripts/auditoria-celular.mjs --so=iphone          um aparelho só
//   node scripts/auditoria-celular.mjs --rodada=depois      outra pasta de prints
//
// As contas vêm do .dev.vars (AUDIT_*), criadas por
// `node scripts/contas-auditoria.mjs --criar [--local]`. A senha nunca é
// impressa: entra no formulário e para ali.
import { chromium, devices, webkit } from "playwright";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
// HTTPS, e não HTTP, mesmo na própria máquina: o cookie de sessão é `Secure`
// (lib/auth.ts), e o WebKit — que é o motor do iPhone — descarta cookie
// `Secure` vindo de http, até em 127.0.0.1. O login respondia 200 e a tela
// seguinte voltava 401 "Entre para acessar seu CRM", como se a senha
// estivesse errada. Sobe com `npm start -- --local-protocol https`.
const BASE = arg("base", "https://127.0.0.1:5173").replace(/\/$/, "");
const SO = arg("so", "");
const RODADA = arg("rodada", "antes");
const PASTA = join("auditoria-celular", RODADA);

// --- credenciais -----------------------------------------------------------
const vars = {};
for (const linha of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
/* As contas nascem e morrem dentro deste script (`com-auditoria.mjs`): conta
   de teste que sobrevive ao teste e conta com acesso ao CRM de verdade. */
const LOCAL = process.argv.includes("--local") || BASE.includes("127.0.0.1");
const PERSONAS = [
  { chave: "AUDIT_DONO", nome: "dono" },
  { chave: "AUDIT_SDR", nome: "sdr" },
  { chave: "AUDIT_CLOSER", nome: "closer" },
];

const APARELHOS = [
  // O iPhone 13 do catálogo vem com a janela de 664px de altura (desconta a
  // barra do Safari). Aqui a janela é a tela cheia, 390x844, que é o número
  // que ele pediu e o do app instalado.
  { nome: "iphone13", motor: webkit, perfil: { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } } },
  { nome: "pixel7", motor: chromium, perfil: devices["Pixel 7"] },
].filter((a) => !SO || a.nome.includes(SO));

// Toda tela do menu. Quem não pode ver uma delas é redirecionado, e o
// relatório registra para onde foi — tela que não abre não é estouro.
const TELAS = [
  "dashboard", "pipeline", "leads", "agenda", "followupInfinite", "tasks",
  "metricas", "compradores", "success", "training", "operations", "operationMap",
  "forms", "courses", "funnels", "experiments", "finance", "integrations",
  "team", "admin", "appearance",
];

/**
 * Quem estourou a largura.
 *
 * Roda no navegador. Mede a página e, quando ela é mais larga que a tela,
 * procura o elemento culpado: o mais EXTERNO cuja borda direita passa da
 * largura da janela. "Mais externo" importa porque estouro se propaga — o
 * filho passa porque o pai deixou —, e consertar o filho mais interno é
 * remendo que a próxima tela desfaz.
 *
 * Elemento dentro de caixa com rolagem horizontal PRÓPRIA é descartado: a
 * tabela de dinheiro rola de lado de propósito, dentro do container dela, e
 * isso não mexe na página.
 */
const MEDIR = `(() => {
  const janela = window.innerWidth;
  const doc = document.documentElement;

  const temRolagemPropria = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === "auto" || o === "scroll") return true;
    }
    return false;
  };
  const nome = (el) => {
    const classe = typeof el.className === "string" ? el.className.trim() : "";
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "")
      + (classe ? "." + classe.split(/\\s+/).slice(0, 3).join(".") : "");
  };

  const quemPassa = () => {
    const lista = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      // Só a borda DIREITA conta. Elemento parado à esquerda do zero (a gaveta
      // fechada, com translateX(-100%)) não cria rolagem em navegador nenhum:
      // scrollWidth cresce para a direita. Contar os dois lados enchia o
      // relatório de "culpado" que não era culpa de nada.
      const passa = r.right - janela;
      if (passa <= 1) continue;
      if (temRolagemPropria(el)) continue;
      let profundidade = 0;
      for (let p = el.parentElement; p; p = p.parentElement) profundidade++;
      lista.push({
        seletor: nome(el), passa: Math.round(passa), largura: Math.round(r.width),
        esquerda: Math.round(r.left), profundidade, texto: (el.textContent || "").trim().slice(0, 40),
      });
    }
    // O mais EXTERNO primeiro: estouro se propaga, e o filho só passa porque o
    // pai deixou. Empate, quem passa mais.
    lista.sort((a, b) => a.profundidade - b.profundidade || b.passa - a.passa);
    return lista.slice(0, 6);
  };

  const culpados = quemPassa();

  /* TEXTO CORTADO DENTRO DA PROPRIA CAIXA.
     Este e o defeito que a medida de largura da pagina nao ve e o olho ve:
     a pagina nao rola para o lado, mas "Saldo das vendas fechadas no periodo"
     perde a ultima letra e "Mentoria AdsBorba" vira "Mentoria AdsB". O
     elemento tem conteudo mais largo do que a caixa, e a caixa corta.
     Caixa com rolagem propria (a tabela larga) nao conta: ali cortar e o
     combinado. */
  const cortados = [];
  /* Quem corta o texto e o ANTEPASSADO, nao o proprio elemento.
     A primeira versao daqui comparava scrollWidth com clientWidth do proprio
     no, e nao achava nada: o rotulo do card nao tem overflow nenhum, ele
     simplesmente passa da borda do cartao, e quem corta e o cartao (ou a
     janela). Entao o teste certo e: a borda direita do texto passa da borda
     direita de quem o corta?
     Caixa com rolagem propria nao conta: ali o texto continua alcancavel. */
  const quemCorta = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === "auto" || o === "scroll") return null;
      if (o === "hidden" || o === "clip") return p;
    }
    return doc;
  };
  for (const el of document.querySelectorAll("body *")) {
    if (el.children.length) continue;
    // Dentro de SVG nao conta: o Mapa da Operacao e uma tela que se arrasta,
    // e a caixa que esta fora do enquadramento agora nao esta "cortada" - ela
    // esta do outro lado do mapa, e o dedo chega la.
    if (el.closest("svg")) continue;
    const texto = (el.textContent || "").trim();
    if (texto.length < 4) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height === 0) continue;
    const pai = quemCorta(el);
    if (!pai) continue;
    const limite = pai === doc ? janela : pai.getBoundingClientRect().right;
    const sobra = Math.round(r.right - limite);
    if (sobra <= 1) continue;
    cortados.push({ seletor: nome(el), sobra, caixa: Math.round(r.width), corta: pai === doc ? "janela" : nome(pai), texto: texto.slice(0, 48) });
  }
  cortados.sort((a, b) => b.sobra - a.sobra);

  // Segunda medição, com o corte do celular.css DESLIGADO.
  //
  // O \`overflow-x: clip\` resolve o sintoma: a tela para de andar. Mas ele
  // esconde a causa, e causa escondida volta na próxima tela. Então aqui o
  // corte é suspenso por um instante, a página é medida de novo e o resultado
  // vai para \`semCorte\`: é essa lista que diz o que consertar na raiz, e é o
  // que a pessoa vê HOJE no publicado, que não tem o corte.
  const alvos = [doc, document.body, ...document.querySelectorAll(".app, .boot")];
  const salvo = alvos.map((el) => el.style.overflowX);
  for (const el of alvos) el.style.setProperty("overflow-x", "visible", "important");
  void doc.offsetWidth;
  const semCorte = { scrollWidth: doc.scrollWidth, culpados: quemPassa() };
  semCorte.estouro = Math.max(0, semCorte.scrollWidth - janela);
  alvos.forEach((el, i) => { el.style.overflowX = salvo[i]; });

  return { janela, scrollWidth: doc.scrollWidth, estouro: Math.max(0, doc.scrollWidth - janela), culpados, semCorte, cortados: cortados.slice(0, 8) };
})()`;

/** Arrasta para o lado e diz se a página andou. */
async function arrastar(pagina) {
  await pagina.evaluate("window.scrollTo(0, 0)");
  const meio = await pagina.evaluate("({x: Math.round(window.innerWidth/2), y: Math.round(window.innerHeight/2)})");
  await pagina.mouse.move(meio.x + 120, meio.y);
  await pagina.mouse.down();
  for (let i = 1; i <= 6; i++) await pagina.mouse.move(meio.x + 120 - i * 40, meio.y);
  await pagina.mouse.up();
  await pagina.waitForTimeout(250);
  return pagina.evaluate("Math.round(Math.max(window.scrollX, document.documentElement.scrollLeft, document.body.scrollLeft))");
}

/**
 * Espera a tela ficar pronta de verdade.
 *
 * A primeira passada fotografou a Agenda escrito "carregando...": 900ms bastam
 * para o React trocar de tela, mas não para o `/api/agenda` responder — e a
 * grade de 24 horas, que é justamente a tela com mais risco de estourar a
 * largura, nunca chegou a aparecer no print.
 */
async function esperarPronto(pagina) {
  await pagina.waitForLoadState("networkidle", { timeout: 9000 }).catch(() => null);
  await pagina.waitForFunction(
    `!/carregando|preparando|somando|calculando/i.test(document.body.innerText.slice(0, 4000))`,
    null, { timeout: 9000 },
  ).catch(() => null);
  await pagina.waitForTimeout(500);
}

const achados = [];

async function registrar(pagina, aparelho, persona, estado) {
  // Volta ao topo antes do print: página inteira fotografada no meio sai com
  // o cabeçalho cortado e o antes/depois deixa de ser comparável.
  await pagina.evaluate("window.scrollTo(0, 0)");
  await pagina.waitForTimeout(150);
  const medida = await pagina.evaluate(MEDIR);
  // O print vem ANTES do teste de arrasto. O arrasto é feito com o ponteiro, e
  // ponteiro arrastando sobre texto SELECIONA o texto: a primeira rodada saiu
  // com meia tela pintada de azul, parecendo defeito de layout onde era marca
  // da própria auditoria.
  const base = join(PASTA, aparelho, persona);
  mkdirSync(base, { recursive: true });
  await pagina.screenshot({ path: join(base, estado + "-tela.png") });
  await pagina.screenshot({ path: join(base, estado + "-inteira.png"), fullPage: true });
  const andou = await arrastar(pagina);
  await pagina.evaluate("window.getSelection && window.getSelection().removeAllRanges()");
  achados.push({ aparelho, persona, estado, ...medida, andou });
  const raiz = medida.semCorte.estouro > 1;
  const marca = medida.estouro > 1 || andou > 0 ? "ESTOUROU" : raiz ? "SO-O-CORTE" : "ok";
  let linha = marca.padEnd(11) + " " + aparelho + "/" + persona + "/" + estado
    + " janela=" + medida.janela + " scroll=" + medida.scrollWidth
    + " semCorte=" + medida.semCorte.scrollWidth + " andou=" + andou;
  for (const c of medida.semCorte.culpados.slice(0, 2)) {
    linha += "\n            raiz: " + c.seletor + " +" + c.passa + "px (largura " + c.largura + ", esq " + c.esquerda + ")";
  }
  for (const c of (medida.cortados || []).slice(0, 3)) {
    linha += "\n            cortado: " + c.seletor + " passa " + c.sobra + "px de " + c.corta + '  "' + c.texto + '"';
  }
  console.log(linha);
}

/** Entra no CRM. A senha vai do .dev.vars direto para o campo. */
async function entrar(pagina, persona) {
  await pagina.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await pagina.waitForSelector(".boot input, .app", { timeout: 30000 });
  if (await pagina.locator(".app").count()) return true;
  const campos = pagina.locator(".boot input");
  await campos.nth(0).fill(vars[persona.chave + "_EMAIL"]);
  await campos.nth(1).fill(vars[persona.chave + "_SENHA"]);
  // Pelo nome, não por posição: a tela tem o olho que mostra a senha e o
  // "Esqueci minha senha", e os dois são `button`. Pegar o último clicava em
  // "Esqueci", que troca a tela e nunca entra.
  await pagina.getByRole("button", { name: /^\s*entrar/i }).first().click();
  await pagina.waitForSelector(".app", { timeout: 30000 }).catch(() => null);
  if (await pagina.locator(".app").count()) return true;
  const recado = await pagina.locator(".boot .erro, .boot [role=alert], .boot p").allTextContents().catch(() => []);
  console.log("          motivo: " + recado.join(" | ").slice(0, 160));
  return false;
}

/** Estados que não são tela: modal, menu, gaveta. */
const SOBREPOSICOES = [
  {
    nome: "menu-lateral",
    tela: "pipeline",
    async abrir(p) {
      await p.locator(".menu-toggle, .sidebar-toggle, .app > header button, .topbar button").first().click({ timeout: 4000 });
      await p.waitForTimeout(400);
    },
  },
  {
    nome: "filtros",
    tela: "pipeline",
    async abrir(p) {
      await p.locator(".filterbar .icon-btn, .filterbar button").first().click({ timeout: 4000 });
      await p.waitForTimeout(350);
    },
  },
  {
    nome: "perfil",
    tela: "pipeline",
    async abrir(p) {
      await p.locator(".perfil-botao").first().click({ timeout: 4000 });
      await p.waitForTimeout(350);
    },
  },
  {
    nome: "modal-novo-lead",
    tela: "leads",
    async abrir(p) {
      await p.getByRole("button", { name: /novo lead/i }).first().click({ timeout: 5000 });
      await p.waitForSelector(".modal, [role=dialog]", { timeout: 5000 });
      await p.waitForTimeout(300);
    },
  },
  {
    nome: "modal-adicionar-venda",
    tela: "leads",
    async abrir(p) {
      await p.getByRole("button", { name: /adicionar venda/i }).first().click({ timeout: 5000 });
      await p.waitForTimeout(450);
    },
  },
  {
    nome: "modal-agendar-call",
    tela: "agenda",
    async abrir(p) {
      await p.getByRole("button", { name: /agendar|marcar call|nova call/i }).first().click({ timeout: 5000 });
      await p.waitForSelector(".modal, [role=dialog]", { timeout: 5000 });
      await p.waitForTimeout(300);
    },
  },
  {
    nome: "ficha-do-lead",
    tela: "pipeline",
    async abrir(p) {
      await p.locator(".lead-card").first().click({ timeout: 5000 });
      await p.waitForTimeout(500);
    },
  },
  {
    nome: "modal-como-foi-a-call",
    // Este e o unico estado que MEXE em dado: mover o card para WIN abre o
    // modal, e o movimento e otimista. Por isso so roda no banco local, nunca
    // no publicado, onde o card e de um lead de verdade da equipe.
    soLocal: true,
    tela: "pipeline",
    async abrir(p) {
      // O modal de resultado nasce de mover o card para WIN/LOSS/FUP. O
      // seletor dentro da ficha é o caminho sem arrastar o card.
      await p.locator(".lead-card").first().click({ timeout: 5000 });
      await p.waitForTimeout(500);
      const sel = p.locator(".card-move select").first();
      const valores = await sel.locator("option").evaluateAll((os) => os.map((o) => o.value));
      const alvo = valores.find((v) => /won|ganh/i.test(v));
      if (!alvo) throw new Error("sem opcao de ganho no seletor da ficha");
      await sel.selectOption(alvo);
      await p.waitForSelector(".modal, [role=dialog]", { timeout: 5000 });
      await p.waitForTimeout(300);
    },
  },
  {
    nome: "aviso-de-venda",
    tela: "pipeline",
    async abrir(p) {
      // Aviso de venda depende de venda paga na última hora, que não existe
      // sob demanda. A marcação abaixo é a mesma de components/aviso-venda.tsx,
      // montada aqui só para medir o desenho dela na tela estreita (nome
      // comprido de propósito, que é o caso que estoura). Some no próximo
      // carregamento e não grava nada em lugar nenhum.
      await p.evaluate(`(() => {
        const app = document.querySelector(".app") || document.body;
        const fora = document.createElement("div");
        fora.className = "venda-avisos";
        fora.setAttribute("role", "status");
        fora.innerHTML = '<article class="venda-aviso"><span class="venda-aviso-icone"></span>'
          + '<div><strong>Venda nova \\u00b7 R$ 4.834,53</strong><p>Mentoria LTA 8.0</p>'
          + '<small>Auditoria de Layout Com Nome Longo \\u00b7 TMB \\u00b7 Mentoria</small></div>'
          + '<button class="icon-btn" aria-label="Fechar aviso"></button></article>';
        app.appendChild(fora);
      })()`);
      await p.waitForTimeout(250);
    },
  },
];

// --- passada ---------------------------------------------------------------
rmSync(PASTA, { recursive: true, force: true });
await comContasDeAuditoria(async (recemCriadas) => {
  Object.assign(vars, recemCriadas);
  for (const aparelho of APARELHOS) {
    const navegador = await aparelho.motor.launch();
    for (const persona of PERSONAS) {
      // O certificado do servidor local é de mentira; em produção vale o de verdade.
      const ctx = await navegador.newContext({ ...aparelho.perfil, locale: "pt-BR", timezoneId: "America/Sao_Paulo", ignoreHTTPSErrors: BASE.includes("127.0.0.1") });
      const pagina = await ctx.newPage();
      const erros = [];
      pagina.on("pageerror", (e) => erros.push(String(e.message).slice(0, 160)));
      await pagina.goto(BASE + "/", { waitUntil: "domcontentloaded" }).catch(() => null);
      await pagina.waitForTimeout(800);
      await registrar(pagina, aparelho.nome, persona.nome, "00-login");
      if (!(await entrar(pagina, persona))) {
        console.log("!!        " + aparelho.nome + "/" + persona.nome + ": nao entrou");
        await ctx.close();
        continue;
      }
      for (const tela of TELAS) {
        await pagina.evaluate("window.location.hash = " + JSON.stringify(tela));
        await pagina.waitForTimeout(600);
        await esperarPronto(pagina);
        const onde = await pagina.evaluate("location.hash.slice(1)");
        if (onde !== tela) {
          console.log("--        " + aparelho.nome + "/" + persona.nome + "/" + tela + ": sem acesso (foi para " + onde + ")");
          continue;
        }
        await registrar(pagina, aparelho.nome, persona.nome, "tela-" + tela);
      }
      for (const s of SOBREPOSICOES) {
        if (s.soLocal && !BASE.includes("127.0.0.1")) {
          console.log("--        " + aparelho.nome + "/" + persona.nome + "/" + s.nome + ": pulado no publicado (mexe em card de verdade)");
          continue;
        }
        try {
          await pagina.evaluate("window.location.hash = " + JSON.stringify(s.tela));
          await pagina.waitForTimeout(600);
          await esperarPronto(pagina);
          if ((await pagina.evaluate("location.hash.slice(1)")) !== s.tela) continue;
          await s.abrir(pagina);
          await registrar(pagina, aparelho.nome, persona.nome, "sobre-" + s.nome);
          await pagina.keyboard.press("Escape").catch(() => null);
          await pagina.waitForTimeout(250);
        } catch (e) {
          console.log("--        " + aparelho.nome + "/" + persona.nome + "/" + s.nome + ": nao abriu ("
            + String(e.message).split("\n")[0].slice(0, 70) + ")");
        }
      }
      if (erros.length) console.log("!!        erros de JS em " + aparelho.nome + "/" + persona.nome + ": " + [...new Set(erros)].join(" | "));
      await ctx.close();
    }
    await navegador.close();
  }

  mkdirSync(PASTA, { recursive: true });
  writeFileSync(join(PASTA, "medidas.json"), JSON.stringify({ base: BASE, em: new Date().toISOString(), achados }, null, 1));
}, { local: LOCAL });

const ruins = achados.filter((a) => a.estouro > 1 || a.andou > 0);
const comRaiz = achados.filter((a) => a.semCorte.estouro > 1);
console.log("");
console.log(achados.length + " estados medidos.");
console.log(ruins.length + " ainda andam para o lado; " + comRaiz.length + " so nao andam porque o corte segura.");

// Agrupa por culpado: a mesma classe estoura em quinze telas e o conserto e
// um so. E isso que diz onde mexer.
const porCulpado = new Map();
for (const a of comRaiz) {
  for (const c of a.semCorte.culpados.slice(0, 2)) {
    const v = porCulpado.get(c.seletor) || { seletor: c.seletor, estados: [], maior: 0, largura: c.largura, esquerda: c.esquerda };
    v.estados.push(a.aparelho + "/" + a.persona + "/" + a.estado);
    v.maior = Math.max(v.maior, c.passa);
    porCulpado.set(c.seletor, v);
  }
}
console.log("");
console.log("Culpados, do que mais aparece para o que menos:");
for (const v of [...porCulpado.values()].sort((x, y) => y.estados.length - x.estados.length)) {
  console.log("  " + v.seletor + "  +" + v.maior + "px  largura " + v.largura + "  esq " + v.esquerda + "  em " + v.estados.length + " estado(s)");
  console.log("      ex.: " + v.estados.slice(0, 3).join(", "));
}
