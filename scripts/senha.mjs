// Define a senha de um usuário direto no banco local.
//
//   node scripts/senha.mjs dono@exemplo.com "minha senha"
//
// Existe para desenvolvimento: pula a política de força que a tela aplica
// (10 caracteres, letras e números). Use o link de convite em produção.
// O hash é o mesmo PBKDF2-SHA256/600k de lib/auth.ts, então a senha gravada
// aqui funciona no login normal.
import { spawnSync } from "node:child_process";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { projectRoot } from "./sites-env.mjs";

const ITERATIONS = 600_000;

const email = (process.argv[2] || "").trim().toLowerCase();
const senha = process.argv[3] ?? "";
if (!email || !senha) {
  console.error('Uso: node scripts/senha.mjs <email> "<senha>"');
  process.exit(2);
}

function d1(sql) {
  const r = spawnSync(process.execPath, [
    "--import", pathToFileURL(path.join(projectRoot, "scripts/sites-env.mjs")).href,
    path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js"),
    "d1", "execute", "DB", "--local",
    "--config", path.join(projectRoot, "dist/server/wrangler.json"),
    "--persist-to", path.join(projectRoot, ".wrangler/state"),
    "--command", sql, "--json",
  ], { encoding: "utf8", cwd: projectRoot });
  if (r.status !== 0) throw new Error(r.stderr || "wrangler falhou");
  return JSON.parse(r.stdout.slice(r.stdout.indexOf("[")))[0].results;
}

const esc = (v) => `'${String(v).replace(/'/g, "''")}'`;

const [user] = d1(`SELECT id, email, active FROM users WHERE email = ${esc(email)}`);
if (!user) {
  console.error(`${email} não está na lista de acesso (lib/auth.ts > ALLOWED).`);
  process.exit(1);
}

const salt = randomBytes(16);
const hash = pbkdf2Sync(senha, salt, ITERATIONS, 32, "sha256").toString("base64");
const agora = new Date().toISOString();

d1(`UPDATE users SET password_hash = ${esc(hash)}, password_salt = ${esc(salt.toString("base64"))},
    password_iterations = ${ITERATIONS}, updated_at = ${esc(agora)} WHERE id = ${esc(user.id)}`);
// Trocar senha derruba sessão antiga e convite pendente, igual à tela faz.
d1(`UPDATE sessions SET revoked_at = ${esc(agora)} WHERE user_id = ${esc(user.id)} AND revoked_at IS NULL`);
d1(`UPDATE invites SET used_at = ${esc(agora)} WHERE user_id = ${esc(user.id)} AND used_at IS NULL`);

if (senha.length < 10 || !/[a-zA-Z]/.test(senha) || !/[0-9]/.test(senha)) {
  console.log("\nAVISO: senha abaixo da política da tela (10+ caracteres, letras e números).");
  console.log("Serve para desenvolvimento local. Troque antes de publicar o CRM.\n");
}
console.log(`Senha definida para ${email}. Entre em http://127.0.0.1:5173`);
