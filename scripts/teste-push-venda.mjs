// Manda UM aviso de venda de teste para o aparelho de UMA pessoa.
//
//   node scripts/teste-push-venda.mjs --email=dono@exemplo.com
//   node scripts/teste-push-venda.mjs --email=... --valor=4590 --produto="Mentoria LTA 8.0"
//   node scripts/teste-push-venda.mjs --email=... --listar   só mostra os aparelhos
//
// Existe porque "o aviso não chega" tem três causas possíveis — cadastro do
// aparelho, cifragem e o serviço de push — e sem um disparo dirigido não se
// sabe qual é. O texto é o REAL: sai de `textoDaComissao`, a mesma função que
// a venda de verdade usa, no papel que a pessoa tem na operação.
//
// NÃO grava venda, NÃO escreve em `sales` nem em `sale_commissions`, e fala
// com UM e-mail só — nunca com a equipe. A única escrita possível é a que o
// próprio `avisarPessoa` faz na linha do aparelho (`last_ok_at`, `failures`),
// que é contabilidade de entrega, não dado de operação.
//
// A cifragem e o JWT do VAPID são os do `lib/push.ts`, empacotados aqui: uma
// SEGUNDA implementação de Web Push neste projeto seria exatamente o erro que
// o arquivo original existe para evitar.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const arg = (nome, padrao) => {
  const a = process.argv.find((x) => x.startsWith("--" + nome + "="));
  return a ? a.slice(nome.length + 3) : padrao;
};
const EMAIL = (arg("email", "") || "").trim().toLowerCase();
const LISTAR = process.argv.includes("--listar");
const VALOR = Number(arg("valor", "4590"));
const PRODUTO = arg("produto", "Mentoria LTA 8.0");
const PAPEL = arg("papel", "");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

if (!EMAIL) {
  console.log("falta --email=<endereço>. Este script fala com UMA pessoa, nunca com a equipe.");
  process.exit(1);
}

// --- D1 remoto -------------------------------------------------------------
const cita = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

function d1(sql) {
  const saida = execFileSync(
    process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}

// --- as chaves VAPID, do .dev.vars ----------------------------------------
/* As mesmas que estão nos segredos do worker. Se divergirem, o serviço de push
   responde 403 e é isso que o relatório mostra — divergência de chave é uma
   das causas de "o aviso parou de chegar depois que mexeram no cofre". */
const vars = {};
for (const linha of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = linha.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) vars[m[1]] = m[2].replace(/^"|"$/g, "");
}
if (!vars.VAPID_PUBLIC_KEY || !vars.VAPID_PRIVATE_KEY) {
  console.log("VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY não estão no .dev.vars.");
  process.exit(1);
}

// --- os aparelhos da pessoa ------------------------------------------------
const aparelhos = d1(
  `SELECT p.id, p.endpoint, p.user_agent, p.created_at, p.last_ok_at, p.failures, u.name, u.email, u.active
     FROM push_subscriptions p JOIN users u ON u.id = p.user_id
    WHERE u.email = ${cita(EMAIL)}
    ORDER BY p.created_at DESC`,
);
const todos = d1("SELECT COUNT(*) AS n FROM push_subscriptions")[0]?.n ?? 0;

console.log(`\n${todos} aparelho(s) cadastrado(s) no CRM inteiro.`);
if (!aparelhos.length) {
  console.log(`\nNENHUM aparelho de ${EMAIL} em push_subscriptions.`);
  console.log("O cadastro não existe: a pessoa precisa ligar o aviso no celular");
  console.log("(convite no topo da tela, ou Aparência e sons > avisos no celular).");
  console.log("No iPhone só funciona com o CRM Adicionado à Tela de Início.");
  process.exit(2);
}

const servico = (ep) => (/apple\.com/.test(ep) ? "Apple (iPhone/iPad)" : /fcm\.googleapis|android/.test(ep) ? "Google (Android/Chrome)" : /mozilla/.test(ep) ? "Mozilla" : new URL(ep).host);
for (const a of aparelhos) {
  const qual = /iPhone/.test(a.user_agent || "") ? "iPhone" : /iPad/.test(a.user_agent || "") ? "iPad" : /Android/.test(a.user_agent || "") ? "Android" : /Windows/.test(a.user_agent || "") ? "Windows" : "—";
  console.log(`\n  ${a.name} <${a.email}>${a.active ? "" : "  CONTA DESATIVADA"}`);
  console.log(`  ${qual} · ${servico(a.endpoint)}`);
  console.log(`  cadastrado ${a.created_at} · última entrega ok ${a.last_ok_at || "nunca"} · falhas ${a.failures}`);
}
if (LISTAR) { console.log("\n--listar: nada enviado."); process.exit(0); }

// --- o papel da pessoa na operação, para o texto sair igual ao real --------
const doc = d1("SELECT data FROM crm_workspaces WHERE id = 'main'")[0];
const state = doc?.data ? JSON.parse(doc.data) : { members: [] };
const membro = (state.members ?? []).find((m) => (m.email ?? "").trim().toLowerCase() === EMAIL);
const divisao = state.settings?.divisao ?? state.divisao ?? null;
let papel = PAPEL;
if (!papel) {
  const cargo = (membro?.role ?? membro?.cargo ?? "").toLowerCase();
  const funcao = (membro?.funcao ?? membro?.position ?? "").toLowerCase();
  const dono = (divisao?.donoId && membro?.id === divisao.donoId) || cargo.includes("administrador") || /propriet/.test(cargo);
  const senior = /s[êe]nior/.test(funcao) || /s[êe]nior/.test(cargo);
  papel = dono ? "Dono" : senior ? "Sênior" : /closer/.test(funcao) ? "Closer" : /sdr/.test(funcao) ? "SDR" : "—";
}

// --- o texto real ----------------------------------------------------------
mkdirSync(".sites-runtime", { recursive: true });
const pacoteTexto = join(".sites-runtime", "comissao-texto.mjs");
await build({ entryPoints: ["lib/comissao-texto.ts"], bundle: true, platform: "node", format: "esm", outfile: pacoteTexto });
const { textoDaComissao } = await import("../" + pacoteTexto.replace(/\\/g, "/"));

/* O percentual sai da Divisão gravada no documento, e não de um número escrito
   aqui: aviso de teste que mostra uma fatia diferente da real ensina a conta
   errada a quem está conferindo. */
const operacaoCents = Math.round(VALOR * 100);
const pct = papel === "Dono" || papel === "Sênior"
  ? (divisao?.socios ?? []).find((s) => (s.email ?? "").trim().toLowerCase() === EMAIL)?.percent ?? divisao?.donoPercent ?? 50
  : papel === "Closer" ? divisao?.closerPercent ?? 10 : divisao?.sdrPercent ?? 5;
const MOEDA = arg("moeda", "");
const { titulo, texto } = textoDaComissao(papel, Math.round((operacaoCents * pct) / 100),
  { operacaoCents, produto: PRODUTO, moedaOriginal: MOEDA || null });

// --- o envio, com o código de verdade --------------------------------------
/* `lib/push.ts` fala com `cloudflare:workers` e com o D1 do worker. Os dois
   viram shim aqui: o env sai do .dev.vars e o `db()` fala com o D1 REMOTO pelo
   wrangler. Assim a cifragem exercitada é a que roda em produção. */
const shimEnv = join(".sites-runtime", "shim-env.mjs");
writeFileSync(shimEnv, "export const env = globalThis.__NEXO_ENV__;\n");
const shimD1 = join(".sites-runtime", "shim-d1.mjs");
writeFileSync(shimD1, "export const db = () => globalThis.__NEXO_DB__;\n");

const pacotePush = join(".sites-runtime", "push.mjs");
await build({
  entryPoints: ["lib/push.ts"],
  bundle: true, platform: "node", format: "esm", outfile: pacotePush,
  plugins: [{
    name: "shims",
    setup(b) {
      b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: join(process.cwd(), shimEnv) }));
      b.onResolve({ filter: /^\.\/d1$/ }, () => ({ path: join(process.cwd(), shimD1) }));
    },
  }],
});

globalThis.__NEXO_ENV__ = vars;
globalThis.__NEXO_DB__ = {
  prepare(sql) {
    const pedido = { sql, args: [] };
    const montar = () => {
      let i = 0;
      return pedido.sql.replace(/\?/g, () => cita(pedido.args[i++]));
    };
    const api = {
      bind(...a) { pedido.args = a; return api; },
      async all() { return { results: d1(montar()) }; },
      async first() { return d1(montar())[0] ?? null; },
      async run() { d1(montar()); return { success: true }; },
    };
    return api;
  },
};
const { avisarPessoa } = await import("../" + pacotePush.replace(/\\/g, "/"));

console.log(`\npapel na operação: ${papel}${PAPEL ? " (forçado por --papel)" : ""}`);
console.log("o que vai chegar no celular:");
console.log(`\n    ${titulo}`);
for (const linha of texto.split("\n")) console.log(`    ${linha}`);
console.log("");

/* Tag ÚNICA por disparo, e não a palavra fixa: dois testes com a mesma tag, o
   segundo substitui o primeiro na bandeja — e no iPhone substituição chega sem
   som e sem vibrar, porque o iOS ignora o `renotify`. Foi assim que um teste
   de 01/12 pareceu "o push chegou mudo". A venda de verdade já usa uma tag por
   venda (`nexo-venda-<id>`). */
const r = await avisarPessoa(EMAIL, { titulo, texto, url: "/", tag: `nexo-venda-teste-${Date.now()}` });
console.log(`enviados ${r.enviados} · removidos ${r.removidos} · falhas ${r.falhas}`);

if (r.enviados) {
  console.log("\nO serviço de push ACEITOU (2xx; a Apple responde 201).");
  console.log("Push aceito não é push mostrado: quem diz é a tela do aparelho.");
} else if (r.removidos) {
  console.log("\nO serviço respondeu 404/410 e a assinatura FOI APAGADA: o app");
  console.log("foi removido da tela de início ou a assinatura venceu. Ligar de novo.");
} else {
  console.log("\nO serviço RECUSOU. As duas causas comuns:");
  console.log("  403 — a chave VAPID do .dev.vars não é a que está no cofre do worker;");
  console.log("  400 — corpo cifrado fora do padrão (rodar `npm test -- push`).");
}
console.log("\nNenhuma venda foi gravada. Ninguém mais foi avisado.");
