import { env } from "cloudflare:workers";
import handler from "vinext/server/fetch-handler";
import { rodarRotinaDeCron } from "../lib/integracoes/cron";
import { runWithConnectorBinding } from "../lib/connector-context";
import { bloqueadoNaInternet } from "../lib/host";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

/** Pela internet, só os webhooks respondem. Ver lib/host.ts. */
function bloqueado(request: Request): boolean {
  const liberado = (env as unknown as Record<string, string | undefined>).APP_PUBLIC_HOST;
  return bloqueadoNaInternet(request.headers.get("host"), new URL(request.url).pathname, liberado);
}

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    if (bloqueado(request)) return new Response("Not found", { status: 404 });
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },

  // Três crons:
  //   * * * * *     busca no relay da Vercel o que chegou de webhook
  //   */15 * * * *  varre Cakto e TMB por API (rede de segurança)
  //   0 9 * * *     reconcilia os últimos 7 dias das duas plataformas
  async scheduled(controller: ScheduledController, _env: Cloudflare.Env, ctx: ExecutionContext) {
    // A escolha da rotina mora em lib/integracoes/cron, porque a rota
    // /api/cron dispara as mesmas na máquina local — lá o disparo de cron do
    // wrangler não chega ao Worker.
    ctx.waitUntil(rodarRotinaDeCron(controller.cron).then(
      ({ rotina, saida }) => {
        // Rodada vazia do relay acontece a cada minuto: não polui o log.
        const vazio = saida && typeof saida === "object" && "buscados" in saida && (saida as { buscados: number }).buscados === 0;
        if (!vazio) console.log(`${rotina}:`, JSON.stringify(saida));
      },
      (e) => console.error(`cron ${controller.cron} falhou:`, e),
    ));
  },
};

export default worker;
