// Ensaio da migração para o quadro de cinco colunas.
//
// O quadro passou a ser: Em conversa → Call agendada → Call feita → WIN / LOSS.
// As etapas antigas `booking` ("marcando call") e `followup` continuam válidas
// no sistema — follow-up tem tela própria —, mas não são mais coluna. Este
// script mostra quantos leads mudariam de etapa de verdade se a gente decidir
// normalizar o banco.
//
//   node scripts/migrar-etapas.mjs            ensaio (padrão): só mostra
//   node scripts/migrar-etapas.mjs --aplicar  grava (não rode sem combinar)
//
// REGRA
//   booking            → conversation   (ainda não tem call marcada)
//   followup com call  → callDone       (já teve call, está em retomada)
//   followup sem call  → conversation   (nunca teve call; voltou para conversa)
//   scheduled com call realizada → callDone
//
// Nada aqui apaga lead. O que muda é o campo `stage`.
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

const RAIZ = "C:/Users/Pichau/Trabalho/nexo-crm2";
const LOCAL = `${RAIZ}/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite`;
const APLICAR = process.argv.includes("--aplicar");

const tmp = `${process.env.TEMP}/nexo-migracao`;
mkdirSync(tmp, { recursive: true });

function python(codigo) {
  const arq = `${tmp}/${randomUUID()}.py`;
  writeFileSync(arq, codigo, "utf8");
  try { return execFileSync("python", [arq], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }); }
  finally { try { unlinkSync(arq); } catch {} }
}

const doc = JSON.parse(python(`
import sqlite3, json
c = sqlite3.connect("file:${LOCAL}?mode=ro", uri=True)
r = c.execute("SELECT data FROM crm_workspaces WHERE id='main'").fetchone()
print(json.dumps({"data": r[0]}))
`));
const estado = JSON.parse(doc.data);

const temCallRealizada = new Set(
  estado.meetings.filter((m) => m.status === "Realizada").map((m) => m.dealId),
);
const temQualquerCall = new Set(estado.meetings.map((m) => m.dealId));

const destino = (d) => {
  if (d.stage === "booking") return "conversation";
  if (d.stage === "followup") return temQualquerCall.has(d.id) ? "callDone" : "conversation";
  if (d.stage === "scheduled" && temCallRealizada.has(d.id)) return "callDone";
  return d.stage;
};

const antes = {};
for (const d of estado.deals) antes[d.stage] = (antes[d.stage] ?? 0) + 1;

const mudam = estado.deals.filter((d) => destino(d) !== d.stage);
const porMovimento = {};
for (const d of mudam) {
  const k = `${d.stage} → ${destino(d)}`;
  porMovimento[k] = (porMovimento[k] ?? 0) + 1;
}

const depois = {};
for (const d of estado.deals) {
  const alvo = destino(d);
  depois[alvo] = (depois[alvo] ?? 0) + 1;
}

const ORDEM = ["conversation", "booking", "scheduled", "callDone", "followup", "won", "lost"];
const NOME = {
  conversation: "Em conversa", booking: "Marcando call (sai do quadro)",
  scheduled: "Call agendada", callDone: "Call feita", followup: "FUP (tela própria)",
  won: "WIN", lost: "LOSS",
};

console.log(`${estado.deals.length} leads no documento\n`);
console.log(`${"etapa".padEnd(32)}${"hoje".padStart(7)}${"depois".padStart(9)}`);
for (const k of ORDEM) {
  const a = antes[k] ?? 0, b = depois[k] ?? 0;
  if (!a && !b) continue;
  console.log(`${NOME[k].padEnd(32)}${String(a).padStart(7)}${String(b).padStart(9)}${a !== b ? "   ←" : ""}`);
}

console.log(`\n${mudam.length} lead(s) mudam de etapa:`);
if (!mudam.length) console.log("  nenhum");
for (const [mov, n] of Object.entries(porMovimento)) console.log(`  ${n.toString().padStart(4)} · ${mov}`);

console.log("\nno quadro de cinco colunas, sem migrar nada, eles já aparecem assim:");
const colunas = { conversation: 0, scheduled: 0, callDone: 0, won: 0, lost: 0 };
for (const d of estado.deals) {
  const c = d.stage === "booking" ? "conversation" : d.stage === "followup" ? "callDone" : d.stage;
  if (c in colunas) colunas[c] += 1;
}
for (const [k, v] of Object.entries(colunas)) console.log(`  ${NOME[k].padEnd(32)}${String(v).padStart(7)}`);

if (!APLICAR) {
  console.log("\nensaio: nada foi gravado.");
  process.exit(0);
}

for (const d of estado.deals) d.stage = destino(d);
const texto = JSON.stringify(estado);
const aspas = (s) => `'${s.replace(/'/g, "''")}'`;
const pedacos = [];
for (let i = 0; i < texto.length; i += 40_000) pedacos.push(texto.slice(i, i + 40_000));
python(`
import sqlite3
c = sqlite3.connect(r"${LOCAL}")
c.executescript(${JSON.stringify([
  `UPDATE crm_workspaces SET data = '' WHERE id='main';`,
  ...pedacos.map((p) => `UPDATE crm_workspaces SET data = data || ${aspas(p)} WHERE id='main';`),
  `UPDATE crm_workspaces SET revision = revision + 1 WHERE id='main';`,
].join("\n"))})
c.commit()
print("ok")
`);
console.log(`\n${mudam.length} lead(s) migrados.`);
