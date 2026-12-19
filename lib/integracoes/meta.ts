// Conversas que chegam pela Meta: Instagram Direct e WhatsApp Cloud API.
//
// Os dois falam o mesmo protocolo e caem no mesmo webhook do aplicativo, então
// quem separa é o campo `object` do corpo:
//
//   object: "instagram"                 -> direct do Instagram
//   object: "whatsapp_business_account" -> mensagem do WhatsApp
//
// O Instagram já tinha adaptador próprio (lib/instagram-webhook.ts); aqui
// entra o do WhatsApp e o despacho entre os dois. As mensagens entram no
// documento do CRM pelo mesmo contrato normalizado de `lib/inbound.ts`, com a
// mesma deduplicação por evento — venda continua nas tabelas de `lib/d1`.
import { env } from "cloudflare:workers";
import { ingestEvent, type IncomingEvent } from "../inbound";
import { ingestInstagramWebhook } from "../instagram-ingest";
import type { InstagramBinding } from "../instagram-webhook";
import { upgradeState } from "../operations";
import { uid, type State } from "../crm";
import { db } from "../d1";

export const META_MAX_BODY = 128 * 1024;

/** Qual número do WhatsApp entrega em qual operação do CRM. */
export type WhatsappBinding = { phoneNumberId: string; project: string; display?: string };

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const identifier = (v: unknown): v is string => typeof v === "string" && /^\d{5,40}$/.test(v);
/** Campo aninhado que só serve se for objeto. Evita `any` para descer no payload. */
const dentro = (v: unknown, campo: string): Record<string, unknown> | null => {
  if (!record(v)) return null;
  const filho = v[campo];
  return record(filho) ? filho : null;
};
const texto_de = (v: unknown, campo: string): string => {
  if (!record(v)) return "";
  const valor = v[campo];
  return typeof valor === "string" ? valor.trim() : "";
};
const lista = (v: unknown, campo: string): unknown[] => {
  if (!record(v)) return [];
  const valor = v[campo];
  return Array.isArray(valor) ? valor : [];
};

/**
 * `WHATSAPP_ACCOUNTS_JSON` tem a mesma forma do equivalente do Instagram:
 * `[{"phoneNumberId":"123...","project":"Mentoria","display":"+55 48 ..."}]`
 *
 * A operação de destino nunca vem do corpo do webhook — quem manda o evento
 * não escolhe onde o lead cai.
 */
export function whatsappBindings(raw?: string): WhatsappBinding[] {
  if (!raw) return [];
  const list: unknown = JSON.parse(raw);
  if (!Array.isArray(list) || list.length > 50) throw new Error("Configuração do WhatsApp inválida.");
  const ids = new Set<string>(), projects = new Set<string>();
  return list.map((item: unknown) => {
    if (!record(item) || !identifier(item.phoneNumberId) || typeof item.project !== "string" || !item.project.trim()
      || item.project.length > 300 || ids.has(item.phoneNumberId) || projects.has(item.project)) {
      throw new Error("Configuração do WhatsApp inválida.");
    }
    if (item.display !== undefined && (typeof item.display !== "string" || item.display.length > 40)) {
      throw new Error("Configuração do WhatsApp inválida.");
    }
    ids.add(item.phoneNumberId); projects.add(item.project);
    return { phoneNumberId: item.phoneNumberId, project: item.project, display: item.display };
  });
}

/** Assinatura do webhook da Meta: HMAC-SHA256 do corpo cru, em `x-hub-signature-256`. */
export async function verifyMetaSignature(secret: string, body: Uint8Array, signature: string | null) {
  if (!secret || !signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.slice(7).match(/.{2}/g)!, (p) => parseInt(p, 16));
  return crypto.subtle.verify("HMAC", key, bytes, new Uint8Array(body));
}

async function eventKey(prefix: string, phoneNumberId: string, wamid: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(wamid));
  return `${prefix}:${phoneNumberId}:${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const texto = (m: Record<string, unknown>): string => {
  const corpo = texto_de(dentro(m, "text"), "body");
  if (corpo) return corpo;
  const botao = texto_de(dentro(m, "button"), "text");
  if (botao) return botao;
  const interativo = dentro(m, "interactive");
  if (interativo) {
    const escolha = texto_de(dentro(interativo, "button_reply"), "title")
      || texto_de(dentro(interativo, "list_reply"), "title");
    if (escolha) return escolha;
  }
  // Mídia não é baixada: o CRM não guarda arquivo de conversa, só o aviso.
  const tipos: Record<string, string> = {
    image: "Imagem recebida", video: "Vídeo recebido", audio: "Áudio recebido", voice: "Áudio recebido",
    document: "Documento recebido", sticker: "Figurinha recebida", location: "Localização recebida",
    contacts: "Contato recebido",
  };
  const t = tipos[String(m.type ?? "")];
  return t ? `[${t} no WhatsApp. Abra o WhatsApp para visualizar.]` : "";
};

export type WhatsappNormalized = {
  events: (IncomingEvent & { phoneNumberId: string })[];
  /** O que ele respondeu pelo próprio celular (coexistência). */
  echoes: { phoneNumberId: string; project: string; waId: string; text: string; at: string; wamid: string }[];
  ignored: number;
};

/**
 * Normaliza o webhook do WhatsApp Cloud API.
 *
 * Em coexistência, `smb_message_echoes` traz o que ELE mandou do celular. Isso
 * não pode criar lead (senão a própria resposta abre oportunidade), então sai
 * separado e só entra na conversa de um card que já existe.
 */
export async function normalizeWhatsappWebhook(
  body: unknown, bindings: WhatsappBinding[], now = Date.now(),
): Promise<WhatsappNormalized> {
  if (!record(body) || body.object !== "whatsapp_business_account" || !Array.isArray(body.entry) || body.entry.length > 100) {
    throw new Error("Evento WhatsApp inválido.");
  }
  const events: (IncomingEvent & { phoneNumberId: string })[] = [];
  const echoes: WhatsappNormalized["echoes"] = [];
  let ignored = 0, total = 0;

  for (const entry of body.entry) {
    const mudancas = lista(entry, "changes");
    if (!mudancas.length) { ignored++; continue; }
    for (const change of mudancas) {
      const v = dentro(change, "value");
      if (!v) { ignored++; continue; }
      const phoneNumberId = dentro(v, "metadata")?.phone_number_id;
      const binding = identifier(phoneNumberId) ? bindings.find((b) => b.phoneNumberId === phoneNumberId) : undefined;
      // Recibo de entrega/leitura e número não cadastrado não viram nada.
      if (!binding) { ignored++; continue; }

      const nomes = new Map<string, string>();
      for (const c of lista(v, "contacts")) {
        const waId = texto_de(c, "wa_id");
        if (waId) nomes.set(waId, texto_de(dentro(c, "profile"), "name").slice(0, 160));
      }

      for (const item of lista(v, "messages")) {
        if (++total > 200) throw new Error("Lote WhatsApp muito grande.");
        const quando = instante(item, now);
        const de = texto_de(item, "from"), wamid = texto_de(item, "id");
        if (!record(item) || !de || !wamid || wamid.length > 2000 || !quando) { ignored++; continue; }
        const mensagem = texto(item);
        if (!mensagem) { ignored++; continue; }
        events.push({
          eventId: await eventKey("wa", binding.phoneNumberId, wamid),
          channel: "WhatsApp",
          externalContactId: `${binding.phoneNumberId}:${de}`,
          name: nomes.get(de) || `Contato WhatsApp · ${de.slice(-4)}`,
          phone: `+${de.replace(/\D/g, "")}`,
          message: mensagem.slice(0, 5000),
          project: binding.project,
          occurredAt: quando,
          phoneNumberId: binding.phoneNumberId,
        });
      }

      for (const item of lista(v, "message_echoes")) {
        if (++total > 200) throw new Error("Lote WhatsApp muito grande.");
        const quando = instante(item, now);
        const para = texto_de(item, "to"), wamid = texto_de(item, "id");
        if (!record(item) || !para || !wamid || !quando) { ignored++; continue; }
        const mensagem = texto(item);
        if (!mensagem) { ignored++; continue; }
        echoes.push({
          phoneNumberId: binding.phoneNumberId, project: binding.project,
          waId: para, text: mensagem.slice(0, 5000), at: quando, wamid,
        });
      }
    }
  }
  return { events, echoes, ignored };
}

/** `timestamp` vem em segundos, como string. Evento do futuro é descartado. */
function instante(m: unknown, now: number): string | null {
  if (!record(m)) return null;
  const s = Number(m.timestamp);
  if (!Number.isFinite(s) || s <= 0) return null;
  const ms = s * 1000;
  if (ms > now + 300_000) return null;
  return new Date(ms).toISOString();
}

/**
 * Resposta dada pelo celular entra na conversa do card que já existe. Não cria
 * contato nem oportunidade: se o lead ainda não está no CRM, não há onde pôr.
 */
function aplicarEchoes(state: State, echoes: WhatsappNormalized["echoes"]): number {
  let gravados = 0;
  for (const e of echoes) {
    const chave = `${e.project}:WhatsApp:echo:${e.wamid}`;
    if (state.inboundIds?.includes(chave)) continue;
    const externo = `${e.phoneNumberId}:${e.waId}`;
    const digitos = e.waId.replace(/\D/g, "");
    const contato = state.contacts.find((c) =>
      c.project === e.project
      && (c.externalIds?.WhatsApp === externo
        || (digitos.length >= 10 && c.phone.replace(/\D/g, "").endsWith(digitos.slice(-10)))));
    if (!contato) continue;
    const deal = state.deals.find((d) => d.contactId === contato.id && d.project === e.project);
    if (!deal) continue;
    state.messages.push({ id: uid(), dealId: deal.id, channel: "WhatsApp", text: e.text, at: e.at, direction: "out", status: "received" });
    state.inboundIds = [...(state.inboundIds || []), chave];
    if (deal.updatedAt < e.at) deal.updatedAt = e.at;
    gravados++;
  }
  return gravados;
}

export type ResultadoMeta = { canal: "instagram" | "whatsapp" | "desconhecido"; accepted: number; duplicates: number; ignored: number; echoes: number };

export async function ingestWhatsappWebhook(
  input: State, body: unknown, bindings: WhatsappBinding[], now = Date.now(),
): Promise<{ state: State; accepted: number; duplicates: number; ignored: number; echoes: number }> {
  const { events, echoes, ignored } = await normalizeWhatsappWebhook(body, bindings, now);
  let state = upgradeState(input, input.ownerId || input.members[0].id), accepted = 0, duplicates = 0;

  for (const event of events) {
    const r = ingestEvent(state, event);
    state = r.state;
    if (r.duplicate) { duplicates++; continue; }
    accepted++;
    const chave = `${event.project}::WhatsApp`;
    const binding = bindings.find((b) => b.phoneNumberId === event.phoneNumberId)!;
    const anterior = state.integrations[chave];
    state.integrations[chave] = {
      ...anterior,
      account: binding.display || anterior?.account || "",
      notes: anterior?.notes || "",
      project: event.project, channel: "WhatsApp",
      lastWebhookAt: new Date(now).toISOString(),
    };
  }

  const gravados = aplicarEchoes(state, echoes);
  return { state, accepted, duplicates, ignored, echoes: gravados };
}

/**
 * Contas do Instagram, com uma diferença em relação a `instagramBindings`: aqui
 * **várias contas podem cair na mesma operação**.
 *
 * Isso não é luxo. O mesmo perfil tem id diferente dependendo do caminho da API
 * — o login unificado devolve um id de conta de negócio (17841…) e o Instagram
 * Login devolve um id com escopo do app. Qual deles chega no `entry[].id` só se
 * descobre no primeiro evento real; cadastrar os dois evita a mensagem ser
 * descartada calada enquanto se adivinha.
 */
export function contasInstagram(raw?: string): InstagramBinding[] {
  if (!raw) return [];
  const list: unknown = JSON.parse(raw);
  if (!Array.isArray(list) || list.length > 50) throw new Error("Configuração do Instagram inválida.");
  const ids = new Set<string>();
  return list.map((item: unknown) => {
    if (!record(item) || !identifier(item.accountId) || typeof item.project !== "string"
      || !item.project.trim() || item.project.length > 300 || ids.has(item.accountId)) {
      throw new Error("Configuração do Instagram inválida.");
    }
    if (item.username !== undefined && (typeof item.username !== "string" || !/^@?[a-zA-Z0-9._]{1,30}$/.test(item.username))) {
      throw new Error("Configuração do Instagram inválida.");
    }
    ids.add(item.accountId);
    return { accountId: item.accountId, project: item.project, username: item.username as string | undefined };
  });
}

/** Lê as duas configurações; cada uma falha sozinha. */
export function canalBindings() {
  const v = env as unknown as Record<string, string | undefined>;
  let instagram: InstagramBinding[] = [], whatsapp: WhatsappBinding[] = [];
  let erro: string | null = null;
  try { instagram = contasInstagram(v.INSTAGRAM_ACCOUNTS_JSON); }
  catch { erro = "INSTAGRAM_ACCOUNTS_JSON inválido"; }
  try { whatsapp = whatsappBindings(v.WHATSAPP_ACCOUNTS_JSON); }
  catch { erro = erro ? `${erro}; WHATSAPP_ACCOUNTS_JSON inválido` : "WHATSAPP_ACCOUNTS_JSON inválido"; }
  return { instagram, whatsapp, erro };
}

/**
 * Conta que entregou o evento, para o caso de ela não estar cadastrada.
 *
 * Sem isso, o id desconhecido some dentro de `ignored` e não há como saber qual
 * cadastrar — foi exatamente o que aconteceu quando o id veio de um caminho de
 * API diferente do que estava no .dev.vars.
 */
function contasDoEvento(body: unknown): string[] {
  if (!record(body) || !Array.isArray(body.entry)) return [];
  const ids: string[] = [];
  for (const entry of body.entry) {
    const id = record(entry) ? entry.id : null;
    if (typeof id === "string" && id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Aplica um webhook da Meta no documento do CRM.
 *
 * Usa a mesma comparação de revisão do resto do app, com três tentativas: duas
 * mensagens chegando no mesmo instante não podem perder uma à outra. A
 * deduplicação é por evento, então repetir a tentativa não duplica mensagem.
 */
export async function processarEventoMeta(body: unknown, now = Date.now()): Promise<ResultadoMeta> {
  const objeto = record(body) ? String(body.object ?? "") : "";
  const canal = objeto === "instagram" ? "instagram" : objeto === "whatsapp_business_account" ? "whatsapp" : "desconhecido";
  if (canal === "desconhecido") throw new Error(`objeto Meta desconhecido: ${objeto || "(vazio)"}`);

  const { instagram, whatsapp } = canalBindings();
  const bindings = canal === "instagram" ? instagram : whatsapp;
  if (!bindings.length) throw new Error(`nenhuma conta de ${canal} cadastrada`);

  // Conta que entregou não cadastrada: falha dizendo o id, em vez de somar em
  // `ignored` e deixar a mensagem sumir sem explicação.
  if (canal === "instagram") {
    const recebidas = contasDoEvento(body);
    const conhecidas = new Set(instagram.map((b) => b.accountId));
    const estranhas = recebidas.filter((id) => !conhecidas.has(id));
    if (recebidas.length && estranhas.length === recebidas.length) {
      throw new Error(`conta do Instagram não cadastrada: ${estranhas.join(", ")} — acrescente em INSTAGRAM_ACCOUNTS_JSON`);
    }
  }

  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const row = await db().prepare("SELECT data, revision FROM crm_workspaces WHERE id = 'main'")
      .first<{ data: string; revision: number }>();
    if (!row) throw new Error("workspace real ainda não inicializado");

    const estado = JSON.parse(row.data) as State;
    const r = canal === "instagram"
      ? { ...(await ingestInstagramWebhook(estado, body, instagram, now)), echoes: 0 }
      : await ingestWhatsappWebhook(estado, body, whatsapp, now);

    const mudou = r.accepted > 0 || r.echoes > 0;
    if (!mudou) return { canal, accepted: 0, duplicates: r.duplicates, ignored: r.ignored, echoes: 0 };
    if (JSON.stringify(r.state).length >= 4_500_000) throw new Error("limite do workspace atingido");

    const gravou = await db().prepare(
      "UPDATE crm_workspaces SET data = ?, revision = revision + 1, updated_at = ? WHERE id = 'main' AND revision = ?",
    ).bind(JSON.stringify(r.state), new Date().toISOString(), row.revision).run();
    if (gravou.meta.changes === 1) {
      return { canal, accepted: r.accepted, duplicates: r.duplicates, ignored: r.ignored, echoes: r.echoes };
    }
  }
  throw new Error("documento alterado em outra sessão três vezes seguidas");
}
