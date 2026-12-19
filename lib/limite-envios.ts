/**
 * Limite de envios por IP das páginas públicas (`/aplicacao`, `/vagas`).
 *
 * O IP é guardado como hash, nunca cru. Cada página tem a sua tabela, para um
 * formulário não gastar o limite do outro.
 */
import { db } from "./d1";

async function hashDoIp(escopo: string, ip: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${escopo}:${ip}`));
  return [...new Uint8Array(bytes)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function ipDoPedido(request: Request): string {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/** true = pode seguir. Conta o envio na mesma passada. `escopo` vira o nome da tabela. */
export async function dentroDoLimite(escopo: "aplicacao" | "vagas", ip: string, porHora: number): Promise<boolean> {
  const tabela = `${escopo}_envios`;
  await db().prepare(`CREATE TABLE IF NOT EXISTS ${tabela} (chave TEXT NOT NULL, em INTEGER NOT NULL)`).run();
  await db().prepare(`CREATE INDEX IF NOT EXISTS ${tabela}_chave ON ${tabela} (chave, em)`).run();
  const chave = await hashDoIp(escopo, ip);
  const agora = Date.now();
  const linha = await db().prepare(`SELECT COUNT(*) AS n FROM ${tabela} WHERE chave = ? AND em > ?`)
    .bind(chave, agora - 3600_000).first<{ n: number }>();
  if ((linha?.n ?? 0) >= porHora) return false;
  await db().batch([
    db().prepare(`INSERT INTO ${tabela} (chave, em) VALUES (?, ?)`).bind(chave, agora),
    db().prepare(`DELETE FROM ${tabela} WHERE em < ?`).bind(agora - 86400_000),
  ]);
  return true;
}
