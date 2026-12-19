// Estado das fontes de dado, para a tela Integrações.
import { env } from "cloudflare:workers";
import { context, failure } from "@/lib/server";
import { estadoDasFontes, ultimaVenda } from "@/lib/integracoes/fontes";
import { contarNoRelay, relayConfigurado } from "@/lib/integracoes/relay";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  try {
    // Pelo context, e não por userFromRequest: é ele que aplica o gate de tela.
    // Esta rota é a tela Integrações, e a tela Integrações é do admin.
    await context(request);
    const vars = env as unknown as Record<string, string | undefined>;
    const fontes = await estadoDasFontes(vars);
    const relay = relayConfigurado()
      ? { configurado: true, url: (vars.RELAY_URL ?? "").replace(/\/+$/, ""), fila: await contarNoRelay() }
      : { configurado: false, url: null, fila: null };
    return json({
      fontes, relay, vendas: await ultimaVenda(),
      // Nunca devolve segredo: só diz se está preenchido.
      publico: { webhookBase: vars.APP_PUBLIC_HOST ? `https://${vars.APP_PUBLIC_HOST}` : null },
      alertas: fontes.filter((f) => f.configurada && f.status === "sem_sinal").map((f) => f.nome),
    });
  } catch (e) {
    return failure(e);
  }
}
