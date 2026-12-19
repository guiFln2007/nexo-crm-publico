// Copia o banco vivo (o SQLite que o wrangler usa na máquina) para o D1 da
// Cloudflare.
//
// Enquanto o CRM roda local, o banco de verdade é o arquivo em
// `.wrangler/state`. O D1 lá em cima é cópia — e cópia envelhece: no dia em que
// este script nasceu, ele estava 13 horas atrás do local. Antes de virar a
// chave, roda isto.
//
//   node scripts/sincronizar-d1.mjs --ensaio    só mostra o que faria
//   node scripts/sincronizar-d1.mjs --aplicar   grava
//
// TRÊS COISAS QUE O D1 NÃO PERDOA
//  - chave estrangeira é cobrada de verdade (no SQLite local, não): a ordem de
//    inserção importa, e venda órfã é recusada;
//  - statement tem limite de tamanho, então o documento do workspace (meio mega
//    de JSON) entra em pedaços, com `data = data || '<pedaço>'`;
//  - `--file` devolve só o resumo; quem devolve linha é `--command`.
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

const RAIZ = "C:/Users/Pichau/Trabalho/nexo-crm2";
const LOCAL = `${RAIZ}/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite`;
// A config de deploy é gerada dentro de `dist` por scripts/preparar-deploy.mjs.
// Ela já morou na raiz; apontar para lá faz o wrangler morrer com ENOENT no
// meio da virada, que é o pior momento possível.
const CONFIG = "dist/server/wrangler.deploy.json";
const APLICAR = process.argv.includes("--aplicar");

// Pai antes de filho. `sessions` e `login_attempts` ficam de fora: sessão é da
// máquina de quem entrou, e copiar só daria acesso velho a quem já saiu.
const ORDEM = ["users", "products", "buyers", "buyer_identities", "sales", "installments",
  "webhook_events", "audit_log", "invites", "sync_runs"];
const PEDACO = 40_000; // caracteres por statement no documento

const tmp = `${process.env.TEMP}/nexo-d1`;
mkdirSync(tmp, { recursive: true });

function python(codigo) {
  const arq = `${tmp}/${randomUUID()}.py`;
  writeFileSync(arq, codigo, "utf8");
  try { return execFileSync("python", [arq], { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 }); }
  finally { try { unlinkSync(arq); } catch {} }
}

function d1(sqlOuArquivo, { arquivo = false } = {}) {
  const args = ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "nexo-crm", "--remote", "--yes", "--json", "--config", CONFIG];
  args.push(arquivo ? "--file" : "--command", sqlOuArquivo);
  const saida = execFileSync(process.execPath, args, { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
  const i = saida.indexOf("[");
  return i < 0 ? [] : JSON.parse(saida.slice(i)).flatMap((b) => b.results || []);
}

const umValor = (sql) => Object.values(d1(sql)[0] ?? {})[0];

// ---------------------------------------------------------------------------
// 1. Gera o SQL a partir do banco local
// ---------------------------------------------------------------------------
console.log("lendo o banco local…");
const plano = JSON.parse(python(`
import sqlite3, json
c = sqlite3.connect("file:${LOCAL}?mode=ro", uri=True)
c.text_factory = str
tabelas = ${JSON.stringify(ORDEM)}
def esc(v):
    if v is None: return "NULL"
    if isinstance(v, (int, float)): return str(v)
    if isinstance(v, bytes): return "X'" + v.hex() + "'"
    return "'" + str(v).replace("'", "''") + "'"
saida = {"tabelas": [], "documento": None}
for t in tabelas:
    cols = [r[1] for r in c.execute(f"PRAGMA table_info({t})")]
    linhas = []
    for r in c.execute(f"SELECT {','.join(cols)} FROM {t}"):
        linhas.append("(" + ",".join(esc(v) for v in r) + ")")
    saida["tabelas"].append({"nome": t, "colunas": cols, "linhas": linhas})
w = c.execute("SELECT id, owner_id, data, revision, updated_at FROM crm_workspaces WHERE id='main'").fetchone()
saida["documento"] = {"id": w[0], "owner_id": w[1], "data": w[2], "revision": w[3], "updated_at": w[4]}
print(json.dumps(saida))
`));

const total = plano.tabelas.reduce((n, t) => n + t.linhas.length, 0);
console.log(`${total.toLocaleString("pt-BR")} linhas em ${plano.tabelas.length} tabelas · documento com ${plano.documento.data.length.toLocaleString("pt-BR")} caracteres\n`);
for (const t of plano.tabelas) console.log(`  ${t.nome.padEnd(18)}${String(t.linhas.length).padStart(7)}`);

const SO_CONFERIR = process.argv.includes("--conferir");
if (!APLICAR && !SO_CONFERIR) {
  console.log("\nensaio: nada foi gravado. Rode com --aplicar para gravar, ou --conferir para só comparar.");
  process.exit(0);
}

// ---------------------------------------------------------------------------
// 2. Limpa e reescreve, filho antes de pai
// ---------------------------------------------------------------------------
const doc = plano.documento;

if (!SO_CONFERIR) {
console.log("\nlimpando o D1…");
const limpeza = [...ORDEM].reverse().map((t) => `DELETE FROM ${t};`).join("\n");
const arqLimpeza = `${tmp}/limpeza.sql`;
writeFileSync(arqLimpeza, `PRAGMA defer_foreign_keys = true;\n${limpeza}\nDELETE FROM crm_workspaces;`, "utf8");
d1(arqLimpeza, { arquivo: true });

console.log("enviando…");
for (const t of plano.tabelas) {
  if (!t.linhas.length) { console.log(`  ${t.nome.padEnd(18)} vazia`); continue; }
  const arq = `${tmp}/${t.nome}.sql`;
  // Lotes pequenos: INSERT gigante estoura o limite de tamanho do statement.
  const lotes = [];
  for (let i = 0; i < t.linhas.length; i += 200) {
    lotes.push(`INSERT INTO ${t.nome} (${t.colunas.join(",")}) VALUES\n${t.linhas.slice(i, i + 200).join(",\n")};`);
  }
  writeFileSync(arq, `PRAGMA defer_foreign_keys = true;\n${lotes.join("\n")}`, "utf8");
  d1(arq, { arquivo: true });
  console.log(`  ${t.nome.padEnd(18)}${String(t.linhas.length).padStart(7)} enviadas`);
}

// ---------------------------------------------------------------------------
// 3. O documento, em pedaços
// ---------------------------------------------------------------------------
const pedacos = [];
for (let i = 0; i < doc.data.length; i += PEDACO) pedacos.push(doc.data.slice(i, i + PEDACO));
console.log(`\ndocumento do CRM em ${pedacos.length} pedaços…`);

const aspas = (s) => `'${s.replace(/'/g, "''")}'`;
const arqDoc = `${tmp}/documento.sql`;
writeFileSync(arqDoc, [
  `INSERT INTO crm_workspaces (id, owner_id, data, revision, updated_at) VALUES (${aspas(doc.id)}, ${aspas(doc.owner_id)}, '', ${Number(doc.revision) || 0}, ${aspas(doc.updated_at)});`,
  ...pedacos.map((p) => `UPDATE crm_workspaces SET data = data || ${aspas(p)} WHERE id = ${aspas(doc.id)};`),
].join("\n"), "utf8");
d1(arqDoc, { arquivo: true });
}

// ---------------------------------------------------------------------------
// 4. Conferência — só isto prova que deu certo
// ---------------------------------------------------------------------------
console.log("\nconferindo…");
let falhas = 0;
for (const t of plano.tabelas) {
  const la = Number(umValor(`SELECT COUNT(*) n FROM ${t.nome}`));
  const bate = la === t.linhas.length;
  if (!bate) falhas++;
  console.log(`  ${bate ? "ok     " : "DIVERGE"} ${t.nome.padEnd(18)} ${String(t.linhas.length).padStart(6)} aqui · ${String(la).padStart(6)} lá`);
}
const tamanho = Number(umValor("SELECT length(data) n FROM crm_workspaces WHERE id='main'"));
// `length()` do SQLite conta caractere; `.length` do JavaScript conta unidade
// UTF-16, e emoji vale 2. Comparar os dois direto acusa diferença onde não tem:
// os 11 emoji das DMs "sumiam" na conferência. [...s] percorre por caractere.
const caracteres = [...doc.data].length;
const bateDoc = tamanho === caracteres;
if (!bateDoc) falhas++;
console.log(`  ${bateDoc ? "ok     " : "DIVERGE"} documento      ${String(caracteres).padStart(10)} aqui · ${String(tamanho).padStart(6)} lá (caracteres)`);

const leads = umValor("SELECT json_array_length(json_extract(data,'$.deals')) n FROM crm_workspaces WHERE id='main'");
const msgs = umValor("SELECT json_array_length(json_extract(data,'$.messages')) n FROM crm_workspaces WHERE id='main'");
console.log(`  e abre como JSON lá: ${leads} leads, ${msgs} mensagens`);
if (leads === undefined || leads === null) falhas++;

console.log(falhas ? `\n${falhas} divergência(s)` : "\nsincronizado: tudo bate");
process.exit(falhas ? 1 : 0);
