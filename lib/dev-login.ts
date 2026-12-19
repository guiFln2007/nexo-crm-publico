// O login de um clique — e as quatro travas que o mantêm FORA de produção.
//
// Entrar sem senha é a coisa mais perigosa que este CRM pode oferecer. O que
// justifica a existência disto é só o ambiente da máquina, onde a alternativa
// é copiar e colar uma senha sorteada a cada teste. Fora dali, a rota tem de
// se comportar como se não existisse — 404, e não 403: um 403 confirma que o
// caminho existe, e isso já é informação para quem procura.
//
// AS TRAVAS SÃO INDEPENDENTES, e isso é de propósito: cada uma sozinha já
// bastaria, e é preciso que TODAS falhem ao mesmo tempo para a porta abrir.
//
//   1. `DEV_LOGIN=1` na env. Ela só existe em `work/dev-vars.local`, que é um
//      arquivo da máquina, numa pasta ignorada pelo git. Nunca foi, e nunca
//      deve ser, um segredo do Worker.
//   2. `APP_PUBLIC_HOST` AUSENTE. É o segredo que o deploy obriga a existir —
//      sem ele o Worker publicado só responde webhook (ver `lib/endereco.ts`).
//      Se ele existe, este Worker é o publicado, e a porta fecha. Esta é a
//      trava que protege mesmo que alguém publique a `DEV_LOGIN` por engano.
//   3. O HOST DO PEDIDO é local. Conferido no servidor, a partir da URL que o
//      Worker recebeu — e não de um cabeçalho que o cliente escolhe.
//   4. A conta `dev@nexo.local` precisa existir. Ela é criada pelo seed da
//      máquina e não existe em produção; `@nexo.local` é, inclusive, o
//      domínio que o CRM já trata como endereço de teste em `lib/email.ts`.
//
// A quarta mora na rota, porque depende do banco. As três primeiras são puras
// e vivem aqui, para o teste poder provar cada combinação sem subir nada.

/** O e-mail do acesso de teste. Fixo: a rota não aceita escolher quem entrar. */
export const EMAIL_DEV = "dev@nexo.local";

/** O host é a própria máquina? */
export function hostLocal(url: string): boolean {
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  // `::1` chega entre colchetes na URL; `localhost` cobre o nome.
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

/**
 * A porta do login de um clique está aberta?
 *
 * Recebe o que precisa em vez de ler `env` por fora: é o que deixa o teste
 * exercitar as combinações — inclusive a que importa, "alguém publicou a
 * variável sem querer" — sem precisar de um Worker de pé.
 */
export function devLoginLiberado(opcoes: {
  /** `DEV_LOGIN` como ela vem da env. */
  devLogin: string | undefined;
  /** `APP_PUBLIC_HOST`: presente só no Worker publicado. */
  appPublicHost: string | undefined;
  /** A URL que o Worker recebeu. */
  url: string;
}): boolean {
  if (opcoes.devLogin !== "1") return false;
  // Produção se reconhece por este segredo. Com ele, nada abre.
  if ((opcoes.appPublicHost || "").trim()) return false;
  return hostLocal(opcoes.url);
}
