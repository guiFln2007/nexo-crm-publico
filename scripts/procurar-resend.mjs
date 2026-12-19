// Procura a chave do Resend no computador — sem nunca imprimi-la.
//
// O que sai na tela: caminho do arquivo, nome da variável, data de
// modificação e os QUATRO ÚLTIMOS caracteres. Nada mais. Chave de API em log
// de terminal é chave vazada: fica no histórico do shell, no scrollback e em
// qualquer print que alguém mande depois.
//
// Cada candidata é testada numa chamada de leitura (`GET /domains`), que diz
// se ela vale e quais domínios a conta tem — sem enviar nada e sem alterar
// nada.
//
//   node scripts/procurar-resend.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const RAIZ = "C:/Users/Pichau";
const PASTAS = ["Trabalho", "Desktop", "Documents", "Downloads", "source", "projetos", "dev", "repos"];
const IGNORAR = new Set(["node_modules", ".git", ".next", "dist", "build", ".cache", ".wrangler",
  "AppData", ".vercel", "venv", "__pycache__", ".turbo", "out", "coverage"]);
/* Onde chave costuma morar. Extensões soltas entram porque `.env.local`,
   `.dev.vars` e `.env.producao` não têm extensão previsível. */
const INTERESSA = (nome) => /^\.?env(\..+)?$|^\.dev\.vars$|\.env$|^\.envrc$|^wrangler\.(toml|json|jsonc)$|^\.env\.|secrets?\.(json|txt)$/i.test(nome);
const TETO_BYTES = 2 * 1024 * 1024;

const achados = [];
function varrer(dir, nivel = 0) {
  if (nivel > 6) return;
  let itens;
  try { itens = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const item of itens) {
    if (IGNORAR.has(item.name)) continue;
    const caminho = join(dir, item.name);
    if (item.isDirectory()) { varrer(caminho, nivel + 1); continue; }
    if (!INTERESSA(item.name)) continue;
    let texto;
    try {
      if (statSync(caminho).size > TETO_BYTES) continue;
      texto = readFileSync(caminho, "utf8");
    } catch { continue; }

    for (const linha of texto.split(/\r?\n/)) {
      const l = linha.trim();
      if (!l || l.startsWith("#") || l.startsWith("//")) continue;
      /* Dois jeitos de achar: pelo NOME da variável (mesmo que o valor esteja
         vazio, o que já aconteceu aqui) e pelo FORMATO da chave do Resend,
         `re_` seguido de vinte e poucos caracteres — que pega a chave
         guardada com outro nome. */
      const porNome = /^([A-Z0-9_]*RESEND[A-Z0-9_]*)\s*[:=]\s*(.*)$/i.exec(l);
      const porFormato = /(re_[A-Za-z0-9_-]{16,})/.exec(l);
      if (!porNome && !porFormato) continue;
      const variavel = porNome ? porNome[1] : "(sem nome, achada pelo formato)";
      const bruto = porNome ? porNome[2] : porFormato[1];
      const valor = String(bruto).trim().replace(/^["']|["']$/g, "").replace(/[,;]$/, "");
      achados.push({
        arquivo: caminho.replace(/\\/g, "/"),
        variavel,
        modificado: (() => { try { return statSync(caminho).mtime.toISOString().slice(0, 16).replace("T", " "); } catch { return "?"; } })(),
        tamanho: valor.length,
        fim: valor.length >= 4 ? valor.slice(-4) : "(vazia)",
        valor, // fica só na memória; nunca é impresso
      });
    }
  }
}

for (const p of PASTAS) varrer(join(RAIZ, p));
// E a raiz, sem descer nas pastas do sistema.
varrer(RAIZ, 5);

console.log(`${achados.length} candidata(s):\n`);
const vistas = new Set();
const unicas = [];
for (const a of achados) {
  console.log(`  ${a.arquivo}`);
  console.log(`     variável: ${a.variavel} · modificado: ${a.modificado} · ${a.tamanho} caracteres · termina em …${a.fim}`);
  if (a.tamanho >= 16 && !vistas.has(a.valor)) { vistas.add(a.valor); unicas.push(a); }
}
if (!achados.length) console.log("  nenhuma.");

// --- testa cada candidata, só lendo -----------------------------------------
if (unicas.length) {
  console.log(`\nTestando ${unicas.length} chave(s) distinta(s) em GET https://api.resend.com/domains:\n`);
  for (const a of unicas) {
    try {
      const r = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${a.valor}` } });
      const corpo = await r.json().catch(() => null);
      if (r.ok) {
        const dominios = (corpo?.data ?? []).map((d) => `${d.name} (${d.status}${d.region ? ", " + d.region : ""})`);
        console.log(`  …${a.fim} → VÁLIDA. Domínios: ${dominios.length ? dominios.join(" · ") : "nenhum cadastrado"}`);
      } else {
        console.log(`  …${a.fim} → recusada (${r.status} ${corpo?.message || corpo?.name || ""})`);
      }
    } catch (e) {
      console.log(`  …${a.fim} → não deu para testar (${String(e.message).slice(0, 60)})`);
    }
  }
} else if (achados.length) {
  console.log("\nNenhuma das linhas tem valor: são variáveis declaradas e vazias.");
}
console.log("\nNada foi copiado para o .dev.vars nem para os segredos.");
