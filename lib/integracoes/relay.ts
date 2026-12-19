// Busca no relay da Vercel os eventos que chegaram enquanto o CRM estava fora.
//
// O relay já validou a assinatura na entrada — evento inválido nem é guardado
// lá. Aqui o trabalho é processar e confirmar: confirmado, o relay apaga.
// Evento que falhar não é confirmado, então volta na próxima rodada; passados
// 30 dias o relay descarta.
import { env } from "cloudflare:workers";
import { audit } from "../auth";
import { processarEventoMeta } from "./meta";
import { concluirEvento, idDoEvento, nomeDoEvento, processarEvento, registrarEvento, sha256 } from "./processar";
import type { Platform } from "./tipos";

type EventoDoRelay = {
  plataforma: Platform | "meta";
  eventoId: string;
  recebidoEm: string;
  corpo: unknown;
  caminho: string;
};

function config() {
  const v = env as unknown as Record<string, string | undefined>;
  return { url: v.RELAY_URL?.replace(/\/+$/, ""), token: v.RELAY_TOKEN };
}

export const relayConfigurado = () => {
  const { url, token } = config();
  return !!(url && token);
};

type Contagem = { total: number; porPlataforma: Record<string, number>; maisAntigo: string | null };

// A tela Integrações pergunta isso a cada abertura, e a resposta vem da Vercel:
// uns 300 ms de rede por visita. Guarda por 15 segundos, e a varredura zera o
// guardado assim que mexe na fila, para o número nunca aparecer velho.
let contagem: { em: number; valor: Contagem | null } | null = null;
const esquecerContagem = () => { contagem = null; };

/** Quantos esperam no relay, sem baixar nada. */
export async function contarNoRelay(): Promise<Contagem | null> {
  const { url, token } = config();
  if (!url || !token) return null;
  if (contagem && Date.now() - contagem.em < 15000) return contagem.valor;
  try {
    const r = await fetch(`${url}/api/fila?contar=1`, { headers: { "x-nexo-crm-token": token } });
    if (!r.ok) return null;
    const valor = await r.json() as Contagem;
    contagem = { em: Date.now(), valor };
    return valor;
  } catch { return null; }
}

export type ResultadoRelay = {
  buscados: number; processados: number; duplicados: number; falharam: number;
  ignorados: number; confirmados: number; erro?: string;
  /** Mensagens de Instagram e WhatsApp aplicadas no documento do CRM. */
  conversas?: { aceitas: number; duplicadas: number; respostasDoCelular: number };
  ultimoErro?: string;
};

/**
 * Uma passada: busca, processa e confirma.
 *
 * Confirma também o que já era duplicado e o que a gente decidiu ignorar —
 * senão o mesmo evento voltaria para sempre. Só fica no relay o que falhou
 * de verdade e merece nova tentativa.
 */
export async function puxarDoRelay(limite = 50): Promise<ResultadoRelay> {
  const t: ResultadoRelay = { buscados: 0, processados: 0, duplicados: 0, falharam: 0, ignorados: 0, confirmados: 0 };
  const { url, token } = config();
  if (!url || !token) return { ...t, erro: "RELAY_URL ou RELAY_TOKEN ausente" };
  esquecerContagem();

  let eventos: EventoDoRelay[];
  try {
    const r = await fetch(`${url}/api/fila?limite=${limite}`, { headers: { "x-nexo-crm-token": token } });
    if (!r.ok) return { ...t, erro: `relay respondeu ${r.status}` };
    eventos = ((await r.json()) as { eventos?: EventoDoRelay[] }).eventos ?? [];
  } catch (e) {
    return { ...t, erro: e instanceof Error ? e.message : "relay inacessível" };
  }

  t.buscados = eventos.length;
  if (!eventos.length) return t;

  const confirmar: string[] = [];
  for (const ev of eventos) {
    // Conversa da Meta (Instagram e WhatsApp) não passa pelas tabelas de venda:
    // entra no documento do CRM, com deduplicação por mensagem lá dentro. Por
    // isso tem caminho próprio e não usa `webhook_events`.
    if (ev.plataforma === "meta") {
      try {
        const r = await processarEventoMeta(ev.corpo);
        t.processados++;
        confirmar.push(ev.caminho);
        t.conversas = {
          aceitas: (t.conversas?.aceitas ?? 0) + r.accepted,
          duplicadas: (t.conversas?.duplicadas ?? 0) + r.duplicates,
          respostasDoCelular: (t.conversas?.respostasDoCelular ?? 0) + r.echoes,
        };
      } catch (e) {
        // Não confirma: volta na próxima rodada. Conta de conversa não
        // cadastrada ou workspace não aberto conserta sozinho depois.
        t.falharam++;
        t.ultimoErro = e instanceof Error ? e.message : "falha ao processar conversa";
      }
      continue;
    }

    const corpo = (ev.corpo ?? {}) as Record<string, unknown>;
    const plataforma = ev.plataforma as Platform;
    const hash = await sha256(JSON.stringify(ev.corpo));
    const eventoId = ev.eventoId || idDoEvento(plataforma, corpo, hash);

    const { novo } = await registrarEvento(plataforma, eventoId, nomeDoEvento(plataforma, corpo), true, hash);
    if (!novo) { t.duplicados++; confirmar.push(ev.caminho); continue; }

    try {
      await processarEvento(plataforma, nomeDoEvento(plataforma, corpo), corpo);
      await concluirEvento(plataforma, eventoId);
      t.processados++;
      confirmar.push(ev.caminho);
    } catch (e) {
      const erro = e instanceof Error ? e.message : "falha ao processar";
      await concluirEvento(plataforma, eventoId, erro);
      t.falharam++;
      // Não confirma: volta na próxima rodada. Mas o registro local já existe,
      // então a retentativa cai como duplicado e não reprocessa em dobro —
      // por isso a falha é removida da tabela, para a nova tentativa valer.
      await (env as unknown as { DB: D1Database }).DB
        .prepare("DELETE FROM webhook_events WHERE platform = ? AND external_event_id = ? AND processed_at IS NOT NULL AND error IS NOT NULL")
        .bind(plataforma, eventoId).run();
    }
  }

  if (confirmar.length) {
    try {
      const r = await fetch(`${url}/api/fila`, {
        method: "POST",
        headers: { "x-nexo-crm-token": token, "Content-Type": "application/json" },
        body: JSON.stringify({ caminhos: confirmar }),
      });
      if (r.ok) t.confirmados = ((await r.json()) as { apagados?: number }).apagados ?? confirmar.length;
    } catch { /* não confirmou: os eventos voltam na próxima rodada */ }
  }

  if (t.processados || t.falharam) {
    await audit(null, "relay.puxar", undefined, undefined, t);
  }
  return t;
}
