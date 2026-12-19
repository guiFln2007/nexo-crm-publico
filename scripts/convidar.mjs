// Gera um link de convite direto no banco local. Serve para o primeiro acesso
// do administrador, que não tem como se convidar pela tela ainda.
//
//   node scripts/convidar.mjs dono@exemplo.com
//
// Depois disso, os convites dos outros dois saem da tela Equipe.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { projectRoot } from "./sites-env.mjs";

const email = (process.argv[2] || "").trim().toLowerCase();
if (!email) {
  console.error("Uso: node scripts/convidar.mjs <email>");
  process.exit(2);
}

const base = process.env.APP_URL || "http://127.0.0.1:5173";

function d1(sql) {
  const r = spawnSync(process.execPath, [
    // No Windows, --import exige file:// para caminho absoluto.
    "--import", pathToFileURL(path.join(projectRoot, "scripts/sites-env.mjs")).href,
    path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js"),
    "d1", "execute", "DB", "--local",
    "--config", path.join(projectRoot, "dist/server/wrangler.json"),
    "--persist-to", path.join(projectRoot, ".wrangler/state"),
    "--command", sql, "--json",
  ], { encoding: "utf8", cwd: projectRoot });
  if (r.status !== 0) throw new Error(r.stderr || "wrangler falhou");
  // A saída pode vir com linhas de log antes do JSON.
  const i = r.stdout.indexOf("[");
  return JSON.parse(r.stdout.slice(i))[0].results;
}

const escape = (v) => `'${String(v).replace(/'/g, "''")}'`;

const [user] = d1(`SELECT id, email, active FROM users WHERE email = ${escape(email)}`);
if (!user) {
  console.error(`${email} não está na lista de acesso (lib/auth.ts > ALLOWED). Abra o CRM uma vez para semear os usuários.`);
  process.exit(1);
}
if (!user.active) {
  console.error(`${email} está desativado. Reative na tela Equipe antes de convidar.`);
  process.exit(1);
}

const token = randomBytes(32).toString("hex");
const tokenHash = createHash("sha256").update(token).digest("hex");
const agora = new Date().toISOString();
const expira = new Date(Date.now() + 72 * 3600_000).toISOString();

// Um convite pendente por pessoa: o novo invalida o anterior.
d1(`UPDATE invites SET used_at = ${escape(agora)} WHERE user_id = ${escape(user.id)} AND kind = 'invite' AND used_at IS NULL`);
d1(`INSERT INTO invites (id,user_id,kind,token_hash,expires_at,created_by,created_at)
    VALUES (${escape(crypto.randomUUID())},${escape(user.id)},'invite',${escape(tokenHash)},${escape(expira)},'cli',${escape(agora)})`);

console.log(`\nLink de convite para ${email} (vale 72 horas):\n`);
console.log(`  ${base}/definir-senha?token=${token}\n`);
console.log("Abra no navegador e escolha a senha. O token só existe neste link: o banco guarda apenas o hash.\n");
