// O caminho de volta: traz o D1 da Cloudflare para o banco da máquina.
//
// Existe para a virada ser reversível. Depois de virar, a Cloudflare passa a
// ser a fonte: tudo o que entrar de venda e de DM entra lá. Se precisar voltar
// para a máquina, copiar no sentido contrário (como faz sincronizar-d1.mjs)
// apagaria tudo o que aconteceu desde a virada.
//
//   node scripts/trazer-d1-para-local.mjs            ensaio
//   node scripts/trazer-d1-para-local.mjs --aplicar  grava por cima do local
//
// SEMPRE faz cópia do banco local antes de escrever: se der errado no meio, o
// arquivo de antes está do lado.
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";

const RAIZ = "C:/Users/Pichau/Trabalho/nexo-crm2";
const LOCAL = `${RAIZ}/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite`;
const CONFIG = "dist/server/wrangler.deploy.json";
const APLICAR = process.argv.includes("--aplicar");

const ORDEM = ["users", "products", "buyers", "buyer_identities", "sales", "installments",
  "webhook_events", "audit_log", "invites", "sync_runs"];

const tmp = `${process.env.TEMP}/nexo-volta`;
mkdirSync(tmp, { recursive: true });

function python(codigo) {
  const arq = `${tmp}/${randomUUID()}.py`;
  writeFileSync(arq, codigo, "utf8");
  try { return execFileSync("python", [arq], { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 }); }
  finally { try { unlinkSync(arq); } catch {} }
}

function d1(sql) {
  const saida = execFileSync(process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "nexo-crm", "--remote", "--yes", "--json", "--config", CONFIG, "--command", sql],
    { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 512 * 1024 * 1024 });
  const i = saida.indexOf("[");
  return i < 0 ? [] : JSON.parse(saida.slice(i)).flatMap((b) => b.results || []);
}

console.log("lendo o D1 da Cloudflare…\n");

const contagem = {};
for (const t of ORDEM) contagem[t] = Number(Object.values(d1(`SELECT COUNT(*) n FROM ${t}`)[0] ?? {})[0] ?? 0);
const docInfo = d1("SELECT owner_id, revision, length(data) tamanho, updated_at FROM crm_workspaces WHERE id='main'")[0] ?? {};

const localInfo = JSON.parse(python(`
import sqlite3, json
c = sqlite3.connect("file:${LOCAL}?mode=ro", uri=True)
linhas = {}
for t in ${JSON.stringify(ORDEM)}:
    linhas[t] = c.execute("select count(*) from " + t).fetchone()[0]
w = c.execute("SELECT revision, length(data), updated_at FROM crm_workspaces WHERE id='main'").fetchone()
print(json.dumps({"linhas": linhas, "revision": w[0], "tamanho": w[1], "updated_at": w[2]}))
`));

console.log(`${"tabela".padEnd(18)}${"Cloudflare".padStart(11)}${"aqui".padStart(9)}`);
let total = 0;
for (const t of ORDEM) {
  total += contagem[t];
  const dif = contagem[t] === localInfo.linhas[t] ? "" : "   ←";
  console.log(`${t.padEnd(18)}${String(contagem[t]).padStart(11)}${String(localInfo.linhas[t]).padStart(9)}${dif}`);
}
console.log(`\ndocumento: ${Number(docInfo.tamanho ?? 0).toLocaleString("pt-BR")} caracteres lá (revision ${docInfo.revision}, ${docInfo.updated_at})`);
console.log(`           ${Number(localInfo.tamanho).toLocaleString("pt-BR")} caracteres aqui (revision ${localInfo.revision}, ${localInfo.updated_at})`);

if (!APLICAR) {
  console.log("\nensaio: nada foi gravado. Com --aplicar, o banco da máquina passa a ser uma cópia do D1.");
  process.exit(0);
}

// --- cópia de segurança ----------------------------------------------------
const copia = `${tmp}/local-antes-da-volta-${Date.now()}.sqlite`;
copyFileSync(LOCAL, copia);
console.log(`\ncópia do banco local: ${copia}`);

// --- traz tabela por tabela ------------------------------------------------
const aspas = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
};

const comandos = [`PRAGMA defer_foreign_keys = true;`, ...[...ORDEM].reverse().map((t) => `DELETE FROM ${t};`)];
for (const t of ORDEM) {
  const linhas = d1(`SELECT * FROM ${t}`);
  if (!linhas.length) { console.log(`  ${t.padEnd(18)} vazia`); continue; }
  const cols = Object.keys(linhas[0]);
  for (let i = 0; i < linhas.length; i += 200) {
    const lote = linhas.slice(i, i + 200)
      .map((r) => `(${cols.map((c) => aspas(r[c])).join(",")})`).join(",\n");
    comandos.push(`INSERT INTO ${t} (${cols.join(",")}) VALUES\n${lote};`);
  }
  console.log(`  ${t.padEnd(18)} ${String(linhas.length).padStart(6)} linhas`);
}

// --- o documento -----------------------------------------------------------
const doc = d1("SELECT id, owner_id, data, revision, updated_at FROM crm_workspaces WHERE id='main'")[0];
if (!doc) { console.error("o D1 não tem o documento 'main' — abortando"); process.exit(1); }
comandos.push(`DELETE FROM crm_workspaces;`);
comandos.push(`INSERT INTO crm_workspaces (id, owner_id, data, revision, updated_at) VALUES (${aspas(doc.id)}, ${aspas(doc.owner_id)}, '', ${Number(doc.revision) || 0}, ${aspas(doc.updated_at)});`);
const texto = String(doc.data);
for (let i = 0; i < texto.length; i += 40_000) {
  comandos.push(`UPDATE crm_workspaces SET data = data || ${aspas(texto.slice(i, i + 40_000))} WHERE id = 'main';`);
}

python(`
import sqlite3
c = sqlite3.connect(r"${LOCAL}")
c.executescript(${JSON.stringify(comandos.join("\n"))})
c.commit()
print("ok")
`);

// --- confere ---------------------------------------------------------------
const depois = JSON.parse(python(`
import sqlite3, json
c = sqlite3.connect("file:${LOCAL}?mode=ro", uri=True)
linhas = {t: c.execute("select count(*) from " + t).fetchone()[0] for t in ${JSON.stringify(ORDEM)}}
w = c.execute("SELECT length(data) FROM crm_workspaces WHERE id='main'").fetchone()
print(json.dumps({"linhas": linhas, "tamanho": w[0]}))
`));

let falhas = 0;
console.log("\nconferindo…");
for (const t of ORDEM) {
  const bate = depois.linhas[t] === contagem[t];
  if (!bate) falhas++;
  console.log(`  ${bate ? "ok     " : "DIVERGE"} ${t.padEnd(18)} ${String(contagem[t]).padStart(6)} lá · ${String(depois.linhas[t]).padStart(6)} aqui`);
}
const caracteres = [...texto].length;
const bateDoc = depois.tamanho === caracteres;
if (!bateDoc) falhas++;
console.log(`  ${bateDoc ? "ok     " : "DIVERGE"} documento          ${caracteres} lá · ${depois.tamanho} aqui`);
console.log(falhas ? `\n${falhas} divergência(s). A cópia de antes está em ${copia}` : "\nvolta concluída: o banco da máquina é a cópia do D1.");
process.exit(falhas ? 1 : 0);
