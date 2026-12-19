// O endereço público do CRM, num lugar só.
//
// O bug que originou este arquivo: "Esqueci minha senha" em PRODUÇÃO mandou um
// e-mail com `http://127.0.0.1:5173/definir-senha?token=…`. O link não abria
// para ninguém — e para quem recebeu parecia que o CRM estava quebrado.
//
// A causa não foi variável mal configurada: era um `||` com o endereço local
// escrito no código (`base || "http://127.0.0.1:5173"`), e `APP_URL` nunca
// existiu nos segredos do Worker. Toda vez que alguém pedia o link, a conta
// caía no padrão — que é o endereço da MINHA máquina.
//
// Agora existe uma função só, e a regra dela é: **em produção, nunca um
// endereço local**. Produção se reconhece por `APP_PUBLIC_HOST`, que é o
// segredo que o deploy obriga a existir (sem ele o Worker só responde webhook).
// Rodando na máquina, o endereço local é o certo — é onde a tela está.

import { env } from "cloudflare:workers";

const vars = () => env as unknown as Record<string, string | undefined>;

/** Endereço de desenvolvimento: só vale quando NÃO é produção. */
export const ehLocal = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?/i.test(url);

/** O host publicado, quando este Worker é o publicado. */
export const hostPublicado = () => vars().APP_PUBLIC_HOST || "";

/**
 * A base de todo link que sai do CRM: e-mail, push, `.ics`.
 *
 * Em produção a ordem é APP_URL (se for de verdade), APP_PUBLIC_HOST, e por
 * fim o endereço publicado, escrito aqui. Endereço local é descartado em
 * qualquer uma das três pontas.
 */
export function enderecoPublico(request?: Request): string {
  const limpar = (v: string | undefined) => (v || "").trim().replace(/\/+$/, "");
  const producao = !!hostPublicado();

  const candidatos = [
    limpar(vars().APP_URL),
    producao ? `https://${hostPublicado()}` : "",
    request ? limpar(new URL(request.url).origin) : "",
  ].filter(Boolean);

  for (const c of candidatos) {
    if (producao && ehLocal(c)) continue;   // é isto que o bug pedia
    if (!/^https?:\/\//i.test(c)) continue;
    return c;
  }
  /* Último recurso. Em produção vale o endereço publicado — link que não abre
     é pior do que link para o lugar certo. Fora de produção, a máquina. */
  return producao ? `https://${hostPublicado()}` : "http://127.0.0.1:5173";
}

/** O mesmo endereço, sem o esquema: é a forma que `lib/email-call` usa. */
export const hostPublico = (request?: Request) => enderecoPublico(request).replace(/^https?:\/\//i, "");

/**
 * Última barreira, aplicada em TODO e-mail antes de ele entrar na fila.
 *
 * Mesmo com a função acima, qualquer link novo escrito à mão em qualquer tela
 * pode voltar a apontar para a máquina de quem programou. Aqui o endereço
 * local é trocado pelo público antes de a mensagem sair — e o teste de produção
 * passa a ser uma consequência, não uma promessa.
 *
 * Fora de produção não troca nada: lá o endereço local é o endereço certo.
 */
export function corrigirLinksLocais(texto: string): { texto: string; trocou: number } {
  if (!texto || !hostPublicado()) return { texto, trocou: 0 };
  const publico = `https://${hostPublicado()}`;
  let trocou = 0;
  const saida = texto.replace(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?/gi, () => {
    trocou += 1;
    return publico;
  });
  return { texto: saida, trocou };
}
