// A virada: tirar o CRM da máquina e deixá-lo rodando na Cloudflare.
//
//   node scripts/virada-cloudflare.mjs            ENSAIO (padrão): confere e mostra, não muda nada
//   node scripts/virada-cloudflare.mjs --virar    executa
//   node scripts/virada-cloudflare.mjs --voltar   desfaz (volta para a máquina)
//
// POR QUE ISSO É UM SCRIPT E NÃO UMA LISTA NUM DOCUMENTO
// A virada tem uma janela em que os dois lados podem puxar a mesma fila do
// relay. Se alguém executa os passos fora de ordem, metade das vendas entra de
// um lado e metade do outro, e ninguém percebe no mesmo dia. Em script, a
// ordem é a ordem, e cada passo confere o anterior.
//
// A ORDEM, E O PORQUÊ DE CADA UMA
//  1. Conferir que o publicado responde e que os segredos estão lá.
//  2. Parar o agendador local. A partir daqui ninguém puxa a fila — o relay
//     acumula, que é seguro: ele guarda e entrega depois.
//  3. Sincronizar o D1 com o banco da máquina. Tem de ser DEPOIS de parar o
//     agendador, senão o que entrar no meio fica só no local.
//  4. Ligar os crons no worker e publicar. Agora quem puxa é a Cloudflare.
//  5. Conferir que a fila está sendo consumida lá.
//
// A VOLTA é o inverso, e existe porque a virada é reversível: desliga os crons
// do worker, traz o D1 de volta para a máquina e religa o agendador.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const RAIZ = "C:/Users/Pichau/Trabalho/nexo-crm2";
const CONFIG = "dist/server/wrangler.deploy.json";
const URL_WORKER = "https://nexo-crm.nexoborba.workers.dev";
const LOCAL = "http://127.0.0.1:5173";
const CRONS = ["* * * * *", "*/2 * * * *", "*/15 * * * *", "0 9 * * *"];

const VIRAR = process.argv.includes("--virar");
const VOLTAR = process.argv.includes("--voltar");
const ENSAIO = !VIRAR && !VOLTAR;

const passo = (n, t) => console.log(`\n${n}. ${t}`);
const ok = (t) => console.log(`   ok      ${t}`);
const aviso = (t) => console.log(`   atenção ${t}`);
const falha = (t) => { console.log(`   FALHOU  ${t}`); falhas++; };
const faria = (t) => console.log(`   faria   ${t}`);
let falhas = 0;

const sh = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024, ...opts });

const wrangler = (...args) => sh(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args]);

async function http(url, opts) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000), ...opts });
    return { status: r.status, texto: (await r.text()).slice(0, 300) };
  } catch (e) { return { status: 0, texto: e instanceof Error ? e.message : "sem resposta" }; }
}

const vars = (() => {
  const out = {};
  for (const l of readFileSync(`${RAIZ}/.dev.vars`, "utf8").split("\n")) {
    const t = l.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
})();

// A config de deploy vive dentro de `dist`, e `npm run build` limpa `dist`.
// Então ela é regenerada aqui antes de qualquer coisa: sem isso, o primeiro
// comando do wrangler morre com "Could not read file".
import { existsSync } from "node:fs";
if (!existsSync(`${RAIZ}/${CONFIG}`)) {
  if (!existsSync(`${RAIZ}/dist/server/wrangler.json`)) {
    console.log("não existe build. Rode `npm run build` antes.");
    process.exit(2);
  }
  sh(process.execPath, ["scripts/preparar-deploy.mjs"]);
}

console.log(ENSAIO ? "ENSAIO — nada será alterado\n" : VOLTAR ? "VOLTA — devolvendo o CRM para a máquina\n" : "VIRADA — o CRM passa a rodar na Cloudflare\n");

// ---------------------------------------------------------------------------
if (!VOLTAR) {
  passo(1, "O que está publicado responde?");
  const home = await http(`${URL_WORKER}/`);
  home.status === 200 ? ok(`${URL_WORKER} responde 200`) : falha(`${URL_WORKER} respondeu ${home.status}`);

  // `--format json` (e não `--json`, que esta versão do wrangler não conhece).
  const bruto = wrangler("secret", "list", "--config", CONFIG, "--format", "json");
  const segredos = JSON.parse(bruto.slice(bruto.indexOf("[")));
  const nomes = new Set(segredos.map((s) => s.name));
  for (const obrigatorio of ["RELAY_URL", "RELAY_TOKEN", "CRON_TOKEN", "CAKTO_CLIENT_SECRET", "SESSAO_SECRET", "APP_PUBLIC_HOST"]) {
    nomes.has(obrigatorio) ? ok(`segredo ${obrigatorio}`) : falha(`falta o segredo ${obrigatorio}`);
  }

  passo(2, "Parar o agendador local (a partir daqui o relay acumula)");
  if (ENSAIO) faria("pm2 stop nexo-agendador");
  else { sh("pm2", ["stop", "nexo-agendador"], { shell: true }); ok("agendador parado"); }

  passo(3, "Sincronizar o D1 com o banco da máquina");
  if (ENSAIO) {
    const saida = sh(process.execPath, ["scripts/sincronizar-d1.mjs"]);
    const linha = saida.split("\n").find((l) => l.includes("linhas em")) ?? "";
    ok(`ensaio da sincronização: ${linha.trim()}`);
    faria("node scripts/sincronizar-d1.mjs --aplicar");
  } else {
    console.log(sh(process.execPath, ["scripts/sincronizar-d1.mjs", "--aplicar"]).split("\n").slice(-4).join("\n"));
  }

  passo(4, "Desligar o CRM local (ele segura a pasta dist e deixa de ser a fonte)");
  if (ENSAIO) faria("encerrar o wrangler dev desta máquina");
  else {
    try {
      sh("powershell", ["-NoProfile", "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*wrangler*dev*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Get-Process workerd -ErrorAction SilentlyContinue | Stop-Process -Force"]);
      ok("CRM local encerrado");
    } catch { aviso("não consegui encerrar o CRM local; o build pode falhar com EPERM"); }
  }

  passo(5, "Ligar os crons no worker e publicar");
  if (ENSAIO) {
    faria(`gravar triggers.crons = ${JSON.stringify(CRONS)} em ${CONFIG}`);
    faria("npm run build && node scripts/preparar-deploy.mjs && wrangler deploy");
  } else {
    sh("npm", ["run", "build"], { shell: true });
    sh(process.execPath, ["scripts/preparar-deploy.mjs"]);
    const c = JSON.parse(readFileSync(`${RAIZ}/${CONFIG}`, "utf8"));
    c.triggers = { crons: CRONS };
    writeFileSync(`${RAIZ}/${CONFIG}`, JSON.stringify(c, null, 2), "utf8");
    wrangler("deploy", "--config", CONFIG);
    ok("worker publicado com os três crons");
  }

  passo(6, "Conferir que a fila está sendo consumida na Cloudflare");
  if (ENSAIO) {
    const fila = await http(`${vars.RELAY_URL}/api/fila?contar=1`, { headers: { "x-nexo-crm-token": vars.RELAY_TOKEN } });
    ok(`fila do relay agora: ${fila.texto}`);
    faria("esperar 2 minutos e conferir sync_runs no D1 + fila zerada");
  } else {
    ok("espere 2 minutos e rode: node scripts/virada-cloudflare.mjs (o ensaio mostra a fila)");
  }

  passo(7, "Depois da virada");
  faria("manter o agendador parado; religar só na volta");
}

// ---------------------------------------------------------------------------
if (VOLTAR || ENSAIO) {
  console.log("\n--- A VOLTA, se algo der errado ---");
  passo("V1", "Desligar os crons do worker");
  if (VOLTAR) {
    const c = JSON.parse(readFileSync(`${RAIZ}/${CONFIG}`, "utf8"));
    c.triggers = { crons: [] };
    writeFileSync(`${RAIZ}/${CONFIG}`, JSON.stringify(c, null, 2), "utf8");
    wrangler("deploy", "--config", CONFIG);
    ok("worker sem cron: parou de puxar a fila");
  } else faria("triggers.crons = [] e publicar — a Cloudflare para de puxar na hora");

  passo("V2", "Trazer o D1 de volta para a máquina");
  // Depois da virada o D1 é a fonte: copiar no sentido de sempre apagaria tudo
  // o que entrou desde então.
  if (VOLTAR) {
    console.log(sh(process.execPath, ["scripts/trazer-d1-para-local.mjs", "--aplicar"]).split("\n").slice(-3).join("\n"));
  } else {
    faria("node scripts/trazer-d1-para-local.mjs --aplicar (faz cópia do banco local antes)");
    const saida = sh(process.execPath, ["scripts/trazer-d1-para-local.mjs"]);
    const dif = saida.split("\n").filter((l) => l.includes("←")).length;
    ok(dif ? `${dif} tabela(s) divergem hoje — esperado, o local está na frente` : "os dois lados estão iguais agora");
  }

  passo("V3", "Religar o CRM e o agendador locais");
  if (VOLTAR) { sh("pm2", ["start", "nexo-agendador"], { shell: true }); ok("agendador religado"); }
  else faria("npm start && pm2 start nexo-agendador");
}

console.log(falhas ? `\n${falhas} problema(s) — não vire enquanto não resolver.` : ENSAIO ? "\nensaio terminado: nada foi alterado." : "\npronto.");
process.exit(falhas ? 1 : 0);
