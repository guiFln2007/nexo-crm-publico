/**
 * Quem pode responder o quê, por host.
 *
 * O túnel publica a origem inteira, e a origem inteira é o CRM com dado
 * pessoal de cliente dentro. As plataformas só precisam entregar evento, então
 * requisição que chega por um host que não é a máquina local nem o host
 * publicado só passa em /api/webhooks/*. O resto responde 404, sem dizer que
 * existe.
 */

/**
 * Nome do host, comparável.
 *
 * Tira a porta e o ponto final do FQDN. `nexo-crm.nexoborba.workers.dev.` é o
 * MESMO host que sem o ponto — o ponto é a raiz do DNS, e navegador e curl
 * repassam ele no cabeçalho `Host` quando vem na URL. Sem tirar, a comparação
 * com `APP_PUBLIC_HOST` falhava e o CRM inteiro respondia "Not found".
 */
export function normalizarHost(valor: string | null | undefined): string {
  const bruto = (valor || "").trim().toLowerCase();
  // IPv6 chega entre colchetes: "[::1]:5173", e a porta vem depois deles. Sem
  // colchetes e com mais de um ":" é IPv6 cru ("::1"), que não tem porta para
  // cortar — cortar no primeiro ":" devolveria string vazia.
  const semPorta = bruto.startsWith("[") ? bruto.slice(0, bruto.indexOf("]") + 1)
    : bruto.indexOf(":") !== bruto.lastIndexOf(":") ? bruto
    : bruto.split(":")[0];
  return semPorta.replace(/\.+$/, "");
}

const LOCAIS = ["127.0.0.1", "localhost", "[::1]", "::1", "0.0.0.0"];

export function bloqueadoNaInternet(host: string | null | undefined, pathname: string, liberado?: string): boolean {
  const atual = normalizarHost(host);
  if (LOCAIS.includes(atual)) return false;
  // Host externo configurado explicitamente para servir o CRM inteiro.
  if (liberado && atual === normalizarHost(liberado)) return false;
  return !pathname.startsWith("/api/webhooks/");
}
