// Varredura de segredo e dado pessoal no histórico INTEIRO do git.
//
// Roda antes de abrir o repositório para qualquer pessoa de fora. Não basta
// olhar o que está no HEAD: um arquivo apagado hoje continua dentro do commit
// que o adicionou, e `git clone` leva tudo. Então o que é lido aqui são os
// BLOBS — todo conteúdo que já existiu em qualquer commit, de qualquer ramo.
//
//   node scripts/varrer-segredos.mjs
//
// Sai com código 1 se achar qualquer coisa. O relatório diz o arquivo, o
// commit e o tipo do achado — nunca o valor em si: imprimir o segredo para
// avisar que existe um segredo é o mesmo vazamento, só que no terminal.
import { execFileSync } from "node:child_process";

const git = (args, bin = false) =>
  execFileSync("git", args, { encoding: bin ? "buffer" : "utf8", maxBuffer: 512 * 1024 * 1024 });

/** Nome de arquivo que não deveria existir em repositório nenhum. */
const NOMES_PROIBIDOS = [
  { re: /(^|\/)\.env($|\.)/i, o: "arquivo de ambiente" },
  { re: /(^|\/)\.dev\.vars/i, o: "segredos do wrangler" },
  { re: /\.pem$|\.p12$|\.pfx$|id_rsa|\.ppk$/i, o: "chave privada" },
  { re: /(^|\/)backups?\//i, o: "dump de banco" },
  { re: /\.(sql)$/i, o: "SQL (pode ser dump de dados)" },
  { re: /\.(csv|xlsx)$/i, o: "planilha (pode ter dado de cliente)" },
  { re: /\.(sqlite|sqlite3|db)$/i, o: "banco de dados" },
];

/**
 * Padrões de segredo.
 *
 * São duas famílias: o nome da variável seguido de um valor (o caso de um
 * `.env` colado dentro de um script) e o formato próprio de cada provedor,
 * que se reconhece sozinho mesmo sem nome ao lado.
 */
const SEGREDOS = [
  { re: /\b(CAKTO_CLIENT_SECRET|CAKTO_WEBHOOK_SECRET|TMB_TOKEN|TMB_WEBHOOK_TOKEN|VAPID_PRIVATE_KEY|SESSAO_SECRET|RESEND_API_KEY|INSTAGRAM_SYSTEM_TOKEN|INSTAGRAM_APP_SECRET|META_APP_SECRET|META_VERIFY_TOKEN|RELAY_TOKEN|CRON_TOKEN|ZUPTOS_WEBHOOK_TOKEN|CLOUDFLARE_API_TOKEN)\s*[:=]\s*["']?[A-Za-z0-9_\-./+=]{12,}/, o: "variável de segredo com valor" },
  { re: /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/, o: "chave privada" },
  { re: /\bsk-[A-Za-z0-9]{20,}/, o: "chave de API estilo OpenAI/Anthropic" },
  { re: /\bre_[A-Za-z0-9]{20,}/, o: "chave do Resend" },
  { re: /\bEAA[A-Za-z0-9]{40,}/, o: "token da Meta/Instagram" },
  { re: /\bghp_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/, o: "token do GitHub" },
  { re: /\bAKIA[0-9A-Z]{16}\b/, o: "chave da AWS" },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/, o: "token do Slack" },
];

/** Dado pessoal: o que torna o repositório impublicável mesmo sem segredo. */
const EMAIL = /[A-Za-z0-9._%+-]+@(?!(?:exemplo|example|nexo\.local|test|teste|localhost)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const CPF = /\b\d{11}\b/g;
const TELEFONE = /\b\+?55\d{10,11}\b/g;

/* O e-mail do dono aparece legitimamente em comentário e em script; sozinho
   não é vazamento de base de clientes. O que importa é VOLUME: uma base de
   compradores tem centenas de endereços diferentes. */
const CONHECIDOS = new Set(["dono@exemplo.com", "noreply@anthropic.com"]);
const LIMITE_PESSOAL = 5;

const TEXTO = /\.(ts|tsx|js|jsx|mjs|cjs|json|md|sql|csv|txt|yml|yaml|html|css|sh|env|vars)$|^[^.]+$/i;

/* Tipo de cada objeto numa chamada so. Sem isto o laco pedia `cat-file blob`
   de arvore (um diretorio tambem aparece em `rev-list --objects`, com o nome
   dele como caminho) e o git respondia "bad file" centenas de vezes. */
const TIPOS = new Map();
const CHECK = git(["cat-file", "--batch-all-objects", "--batch-check=%(objectname) %(objecttype) %(objectsize)"]);
for (const l of CHECK.split("\n")) {
  const [sha, tipo, tam] = l.split(" ");
  if (sha) TIPOS.set(sha, { tipo, tam: Number(tam) });
}

// --- todos os blobs que já existiram, com o caminho que tinham -------------
const linhas = git(["rev-list", "--objects", "--all"]).split("\n");
const blobs = new Map(); // sha -> caminho
for (const l of linhas) {
  const i = l.indexOf(" ");
  if (i < 0) continue;
  blobs.set(l.slice(0, i), l.slice(i + 1));
}
process.stderr.write(`${blobs.size} objetos no histórico.\n`);

const achados = [];
const vistos = new Set();
let lidos = 0;

for (const [sha, caminho] of blobs) {
  if (!caminho || vistos.has(caminho + "|" + sha)) continue;

  for (const n of NOMES_PROIBIDOS) {
    if (n.re.test(caminho)) achados.push({ tipo: "NOME", o: n.o, caminho, sha });
  }

  if (!TEXTO.test(caminho)) continue;
  const info = TIPOS.get(sha);
  if (!info || info.tipo !== "blob") continue;
  if (info.tam > 20 * 1024 * 1024) continue;

  let conteudo = "";
  try { conteudo = git(["cat-file", "blob", sha], true).toString("utf8"); } catch { continue; }
  lidos++;

  for (const s of SEGREDOS) {
    if (s.re.test(conteudo)) achados.push({ tipo: "SEGREDO", o: s.o, caminho, sha });
  }

  const emails = new Set((conteudo.match(EMAIL) || []).map((e) => e.toLowerCase()).filter((e) => !CONHECIDOS.has(e)));
  const cpfs = new Set(conteudo.match(CPF) || []);
  const tels = new Set(conteudo.match(TELEFONE) || []);
  if (emails.size >= LIMITE_PESSOAL || cpfs.size >= 50 || tels.size >= LIMITE_PESSOAL) {
    achados.push({
      tipo: "PESSOAL", caminho, sha,
      o: `${emails.size} e-mail(s), ${tels.size} telefone(s), ${cpfs.size} sequência(s) de 11 dígitos`,
    });
  }
}

process.stderr.write(`${lidos} blobs de texto lidos.\n\n`);

// --- em que commits cada achado vive ---------------------------------------
const commitsDe = (caminho) => {
  try {
    return git(["log", "--all", "--format=%h %ad %s", "--date=short", "--", caminho])
      .split("\n").filter(Boolean).slice(0, 3);
  } catch { return []; }
};

if (!achados.length) {
  console.log("LIMPO: nenhum segredo nem dado pessoal no histórico.");
  process.exit(0);
}

const porCaminho = new Map();
for (const a of achados) {
  const atual = porCaminho.get(a.caminho) ?? { caminho: a.caminho, motivos: new Set() };
  atual.motivos.add(`${a.tipo}: ${a.o}`);
  porCaminho.set(a.caminho, atual);
}

console.log(`${porCaminho.size} arquivo(s) com problema no histórico:\n`);
for (const { caminho, motivos } of porCaminho.values()) {
  console.log(`  ${caminho}`);
  for (const m of motivos) console.log(`      ${m}`);
  for (const c of commitsDe(caminho)) console.log(`      commit ${c}`);
  console.log("");
}
process.exit(1);
