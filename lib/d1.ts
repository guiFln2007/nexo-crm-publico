import { env } from "cloudflare:workers";

/**
 * Acesso ao D1 com a checagem num só lugar. O binding é opcional no tipo
 * gerado pelo Cloudflare, e espalhar `!` esconderia a falha de configuração.
 */
export function db(): D1Database {
  if (!env.DB) throw new Error("Banco de dados indisponível. Verifique o binding DB em .openai/hosting.json.");
  return env.DB;
}
