// Trabalho que acontece DEPOIS da resposta, sem segurar quem está esperando.
//
// O caso que pediu isto: o webhook da Cakto. Ele chega, a venda é gravada, e
// aí saía o push e a liberação de acesso — que fala com a área de membros,
// cria o aluno, cria na RatoAds e dispara dois e-mails. São uns seis
// segundos, e a Cakto ficava segurando a conexão esse tempo todo esperando o
// 200. Plataforma que não recebe o 2xx a tempo REENTREGA o evento, e aí a
// mesma venda entra duas vezes.
//
// `waitUntil` é a ferramenta certa no Workers: a resposta sai na hora e o
// isolate continua vivo até a promessa terminar. O trabalho não é perdido,
// só deixa de atrasar o ACK.
//
// O que NÃO vai aqui: gravar a venda. Essa tem de estar no banco antes do
// 200, senão um erro depois da resposta some sem ninguém saber. Aqui entra
// só o que é consequência: avisar e liberar — e os dois já têm fila própria
// com retentativa, então perder uma rodada não perde o acesso de ninguém.
import { waitUntil } from "cloudflare:workers";

/**
 * Toca o trabalho e devolve na hora.
 *
 * Nunca deixa a promessa estourar sem dono: erro aqui vira linha de log, e
 * não um "unhandled rejection" que derruba o isolate no meio de outra coisa.
 *
 * Devolve a promessa (já protegida) para quem precisar esperar — é o que o
 * teste faz. Em produção ninguém espera.
 */
export function depois(rotulo: string, trabalho: () => Promise<unknown>): Promise<unknown> {
  let p: Promise<unknown>;
  try {
    p = Promise.resolve(trabalho());
  } catch (e) {
    console.error(`[depois] ${rotulo} nem começou: ${e instanceof Error ? e.message : e}`);
    return Promise.resolve();
  }
  const seguro = p.catch((e) => {
    console.error(`[depois] ${rotulo} falhou: ${e instanceof Error ? e.message : e}`);
  });
  try {
    waitUntil(seguro);
  } catch {
    /* Fora do runtime do Worker (teste em Node): não há o que estender. A
       promessa segue correndo e quem chamou pode esperar por ela. */
  }
  return seguro;
}
