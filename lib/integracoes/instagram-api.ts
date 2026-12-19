// Falar com o Instagram: descobrir quem é o contato e responder a DM.
//
// O token nasce no relay (no retorno do login) e fica cifrado no cofre de lá.
// Aqui ele é buscado sob demanda e guardado em memória pelo tempo de vida do
// Worker — nunca gravado no banco nem no log.
//
// ENQUANTO NÃO HOUVER TOKEN, nada disso explode: cada função devolve um
// resultado dizendo que falta credencial, e quem chama decide o que mostrar.
// É de propósito: o CRM tem de continuar recebendo DM mesmo sem poder
// responder.
import { env } from "cloudflare:workers";

const GRAPH = "https://graph.facebook.com/v21.0";

/**
 * A janela de 24 horas da Meta: depois da última mensagem do cliente, a conta
 * tem 24h para responder livremente. Passou disso, só com template aprovado —
 * que a gente não tem. Então o CRM avisa antes de deixar escrever.
 */
export const JANELA_HORAS = 24;

export type Credencial = { ok: true; token: string } | { ok: false; motivo: string };

let cache: { token: string; ate: number } | null = null;

const vars = () => env as unknown as Record<string, string | undefined>;

/**
 * Pega o token do cofre do relay. `INSTAGRAM_SYSTEM_TOKEN` do ambiente é só o
 * plano B.
 *
 * A ordem importa e já mordeu: o token do ambiente é antigo e a Graph recusa
 * as consultas com ele (25 falhas seguidas na primeira rodada). O do cofre é o
 * que acabou de sair da autorização do dono, com as permissões certas. Quem
 * chegou por último e foi autorizado de propósito tem de ganhar.
 */
export async function credencial(agora = Date.now()): Promise<Credencial> {
  if (cache && cache.ate > agora) return { ok: true, token: cache.token };

  const url = vars().RELAY_URL, chave = vars().RELAY_TOKEN;
  const doAmbiente = vars().INSTAGRAM_SYSTEM_TOKEN;
  if (!url || !chave) {
    if (doAmbiente) { cache = { token: doAmbiente, ate: agora + 10 * 60_000 }; return { ok: true, token: doAmbiente }; }
    return { ok: false, motivo: "relay não configurado" };
  }

  try {
    const r = await fetch(`${url}/api/segredo?nome=instagram_user_token&valor=1`, {
      headers: { "x-nexo-crm-token": chave },
    });
    // Cofre vazio ou fora do ar: o token do ambiente ainda segura o que der.
    if (r.status === 404 || !r.ok) {
      if (doAmbiente) { cache = { token: doAmbiente, ate: agora + 10 * 60_000 }; return { ok: true, token: doAmbiente }; }
      return { ok: false, motivo: r.status === 404 ? "o token ainda não está no cofre" : `cofre respondeu ${r.status}` };
    }
    const d = await r.json() as { valor?: string; expiraEm?: string };
    if (!d.valor) {
      if (doAmbiente) { cache = { token: doAmbiente, ate: agora + 10 * 60_000 }; return { ok: true, token: doAmbiente }; }
      return { ok: false, motivo: "cofre devolveu vazio" };
    }
    // Cache curto: token trocado no cofre tem de chegar aqui sem reiniciar nada.
    cache = { token: d.valor, ate: agora + 10 * 60_000 };
    return { ok: true, token: d.valor };
  } catch (e) {
    if (doAmbiente) { cache = { token: doAmbiente, ate: agora + 10 * 60_000 }; return { ok: true, token: doAmbiente }; }
    return { ok: false, motivo: e instanceof Error ? e.message : "falha ao ler o cofre" };
  }
}

/** Só para teste: esquece o token guardado. */
export function esquecerCredencial() { cache = null; }

export type Perfil = { igsid: string; username: string | null; nome: string | null };

/**
 * Quem é o dono deste IGSID.
 *
 * O id que chega no webhook não é o @: é um número por conversa. O @ só vem
 * perguntando para a Graph API — e é por isso que 118 contatos aparecem como
 * "Contato Instagram · 1784…" enquanto o token não chega.
 */
export async function perfil(igsid: string): Promise<Perfil | { erro: string }> {
  const c = await credencial();
  if (!c.ok) return { erro: c.motivo };
  try {
    const r = await fetch(`${GRAPH}/${encodeURIComponent(igsid)}?fields=name,username&access_token=${encodeURIComponent(c.token)}`);
    const d = await r.json() as { name?: string; username?: string; error?: { message?: string } };
    if (!r.ok || d.error) return { erro: d.error?.message ?? `graph respondeu ${r.status}` };
    return { igsid, username: d.username ?? null, nome: d.name ?? null };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "falha na Graph" };
  }
}

/** Como o contato deve se chamar no CRM, dado o que a Graph devolveu. */
export function nomeDoContato(p: Perfil): string {
  if (p.username) return `@${p.username}`;
  if (p.nome) return p.nome;
  return `Contato Instagram · ${p.igsid.slice(-6)}`;
}

export type Janela =
  | { aberta: true; fecha: string; minutosRestantes: number }
  | { aberta: false; motivo: "sem mensagem do cliente" | "passou de 24h"; desde?: string };

/**
 * A janela, a partir da última mensagem RECEBIDA. Mensagem que a gente mandou
 * não reabre nada — essa é a regra da Meta, e confundir as duas é o jeito mais
 * fácil de tomar erro na hora de enviar.
 */
export function janela(ultimaEntrada: string | null | undefined, agora = Date.now()): Janela {
  if (!ultimaEntrada) return { aberta: false, motivo: "sem mensagem do cliente" };
  const t = Date.parse(ultimaEntrada);
  if (!Number.isFinite(t)) return { aberta: false, motivo: "sem mensagem do cliente" };
  const limite = t + JANELA_HORAS * 3_600_000;
  if (agora >= limite) return { aberta: false, motivo: "passou de 24h", desde: ultimaEntrada };
  return {
    aberta: true,
    fecha: new Date(limite).toISOString(),
    minutosRestantes: Math.floor((limite - agora) / 60_000),
  };
}

export type Envio = { enviado: true; id: string } | { enviado: false; erro: string };

/** Manda a DM. `de` é o id da conta do Instagram que responde. */
export async function enviarDm(de: string, para: string, texto: string): Promise<Envio> {
  const c = await credencial();
  if (!c.ok) return { enviado: false, erro: c.motivo };
  if (!texto.trim()) return { enviado: false, erro: "mensagem vazia" };
  try {
    const r = await fetch(`${GRAPH}/${encodeURIComponent(de)}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.token}` },
      body: JSON.stringify({ recipient: { id: para }, message: { text: texto.slice(0, 1000) } }),
    });
    const d = await r.json() as { message_id?: string; error?: { message?: string; code?: number } };
    if (!r.ok || d.error) {
      // 10 e 551 são "fora da janela" em dialetos diferentes da Graph.
      const codigo = d.error?.code;
      const fora = codigo === 10 || codigo === 551;
      return { enviado: false, erro: fora ? "a janela de 24h fechou para esta conversa" : (d.error?.message ?? `graph respondeu ${r.status}`) };
    }
    return { enviado: true, id: d.message_id ?? "" };
  } catch (e) {
    return { enviado: false, erro: e instanceof Error ? e.message : "falha ao enviar" };
  }
}
