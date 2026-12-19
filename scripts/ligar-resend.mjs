// Liga o e-mail do CRM reusando a conta Resend que já entrega.
//
// A chave sai do arquivo da operação LTA (`producao/LTA2/lta-deploy/.env.local`)
// e entra no `.dev.vars` e nos segredos do Worker por STDIN. Ela não passa por
// linha de comando, não aparece em log e não é impressa: o que o terminal
// mostra são os quatro últimos caracteres, que bastam para conferir qual é.
//
// Linha de comando é o pior lugar para um segredo: fica no histórico do shell,
// aparece na lista de processos e vai parar em qualquer print da tela.
//
//   node scripts/ligar-resend.mjs            confere e mostra o que falta
//   node scripts/ligar-resend.mjs --gravar   grava no .dev.vars
//   node scripts/ligar-resend.mjs --segredos sobe para os segredos do Worker
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const ORIGEM = "C:/Users/Pichau/Trabalho/producao/LTA2/lta-deploy/.env.local";
const REMETENTE = "Nexo CRM <nexo@mail.exemplo.com.br>";
const RESPONDER = "dono@exemplo.com";

function ler(caminho) {
  const o = {};
  for (const l of readFileSync(caminho, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
    if (m) o[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return o;
}

const fim = (v) => (v && v.length >= 4 ? `…${v.slice(-4)}` : "(vazio)");
const chave = ler(ORIGEM).RESEND_API_KEY;
if (!chave) { console.error(`Sem RESEND_API_KEY em ${ORIGEM}`); process.exit(1); }
console.log(`chave da operação LTA: ${chave.length} caracteres, termina em ${fim(chave)}`);

// --- o domínio aguenta enviar? -------------------------------------------
const r = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${chave}` } });
if (!r.ok) { console.error(`O Resend recusou a chave (${r.status}).`); process.exit(1); }
const dominios = ((await r.json()).data ?? []);
const alvo = dominios.find((d) => d.name === "mail.ratoads.com.br");
console.log(`domínio mail.ratoads.com.br: ${alvo ? `${alvo.status} (${alvo.region})` : "NÃO está nesta conta"}`);
if (!alvo || alvo.status !== "verified") {
  console.error("O domínio precisa estar `verified` para o CRM enviar por ele.");
  process.exit(1);
}

// --- .dev.vars -------------------------------------------------------------
if (process.argv.includes("--gravar")) {
  let texto = readFileSync(".dev.vars", "utf8");
  const por = (nome, valor) => {
    const linha = `${nome}=${valor}`;
    texto = new RegExp(`^${nome}=.*$`, "m").test(texto)
      ? texto.replace(new RegExp(`^${nome}=.*$`, "m"), linha)
      : `${texto.replace(/\s*$/, "")}\n${linha}\n`;
  };
  por("RESEND_API_KEY", chave);
  por("RESEND_FROM", REMETENTE);
  por("RESEND_REPLY_TO", RESPONDER);
  writeFileSync(".dev.vars", texto, "utf8");
  console.log(`.dev.vars: RESEND_API_KEY (${fim(chave)}), RESEND_FROM e RESEND_REPLY_TO gravados`);
}

// --- segredos do Worker ----------------------------------------------------
if (process.argv.includes("--segredos")) {
  const subir = (nome, valor) => {
    // Por STDIN: `--value` colocaria o segredo na linha de comando.
    const saida = spawnSync("npx", ["wrangler", "secret", "put", nome, "--name", "nexo-crm"], {
      input: valor, encoding: "utf8", shell: true,
    });
    const ok = saida.status === 0;
    console.log(`  ${ok ? "ok    " : "FALHOU"} segredo ${nome}${ok ? "" : `: ${(saida.stderr || "").slice(0, 200)}`}`);
    return ok;
  };
  console.log("\nsubindo para os segredos do Worker (por stdin, sem passar pela linha de comando):");
  subir("RESEND_API_KEY", chave);
  subir("RESEND_FROM", REMETENTE);
  subir("RESEND_REPLY_TO", RESPONDER);
}

console.log(`\nremetente: ${REMETENTE} · responder para: ${RESPONDER}`);
