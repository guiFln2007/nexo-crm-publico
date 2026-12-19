// Saúde de cada fonte de dado, para a tela Integrações.
//
// "sem sinal" por mais de 24h é o alerta que importa: webhook que parou de
// chegar não dá erro em lugar nenhum, só silencia.
import { db } from "../d1";
import type { State } from "../crm";
import { canalBindings } from "./meta";

export type Fonte = {
  id: string; nome: string; tipo: "api" | "webhook";
  configurada: boolean; status: "ok" | "erro" | "sem_sinal" | "nao_configurada";
  ultimoEvento: string | null; ultimoErro: string | null; erroEm: string | null;
  eventos24h: number; recusados24h: number; detalhe: string;
};

const HORAS24 = () => new Date(Date.now() - 86_400_000).toISOString();

/** O resumo da rodada do relay, dito em português. */
function emFrase(detalhe: string | null): string {
  if (!detalhe) return "última busca sem novidade";
  try {
    const t = JSON.parse(detalhe) as Record<string, number>;
    const p = Number(t.processados ?? 0), f = Number(t.falharam ?? 0);
    const partes = [`${p} ${p === 1 ? "entrega processada" : "entregas processadas"}`];
    partes.push(`${f} ${f === 1 ? "falha" : "falhas"}`);
    return partes.join(", ");
  } catch { return "última busca concluída"; }
}

export async function estadoDasFontes(vars: Record<string, string | undefined>): Promise<Fonte[]> {
  const desde = HORAS24();
  const fontes: Fonte[] = [];

  // --- Cakto por API: a última execução bem-sucedida é o sinal de vida. ---
  const runCakto = await db().prepare(
    `SELECT started_at, finished_at, error, created, updated FROM sync_runs
     WHERE platform = 'cakto' AND kind IN ('full','reconcile','products') ORDER BY started_at DESC LIMIT 1`,
  ).first<{ started_at: string; finished_at: string | null; error: string | null; created: number; updated: number }>();
  const caktoConfig = !!(vars.CAKTO_CLIENT_ID && vars.CAKTO_CLIENT_SECRET);
  fontes.push({
    id: "cakto-api", nome: "Cakto · API", tipo: "api",
    configurada: caktoConfig,
    status: !caktoConfig ? "nao_configurada"
      : runCakto?.error ? "erro"
      : !runCakto || runCakto.started_at < desde ? "sem_sinal" : "ok",
    ultimoEvento: runCakto?.finished_at ?? runCakto?.started_at ?? null,
    ultimoErro: runCakto?.error ?? null, erroEm: runCakto?.error ? runCakto.started_at : null,
    eventos24h: 0, recusados24h: 0,
    detalhe: runCakto ? `última busca: ${runCakto.created} novas, ${runCakto.updated} atualizadas` : "nunca executada",
  });

  // --- TMB por API: a sondagem de venda nova roda a cada minuto. ---
  const runTmb = await db().prepare(
    `SELECT started_at, finished_at, error, created, updated FROM sync_runs
     WHERE platform = 'tmb' ORDER BY started_at DESC LIMIT 1`,
  ).first<{ started_at: string; finished_at: string | null; error: string | null; created: number; updated: number }>();
  const tmbConfig = !!(vars.TMB_EMAIL && vars.TMB_SENHA) || !!vars.TMB_TOKEN;
  fontes.push({
    id: "tmb-api", nome: "TMB · API", tipo: "api",
    configurada: tmbConfig,
    status: !tmbConfig ? "nao_configurada"
      : runTmb?.error ? "erro"
      : !runTmb || runTmb.started_at < desde ? "sem_sinal" : "ok",
    ultimoEvento: runTmb?.finished_at ?? runTmb?.started_at ?? null,
    ultimoErro: runTmb?.error ?? null, erroEm: runTmb?.error ? runTmb.started_at : null,
    eventos24h: 0, recusados24h: 0,
    detalhe: runTmb ? `última busca: ${runTmb.created} novas, ${runTmb.updated} atualizadas` : "nunca executada",
  });

  /* --- Resend: o e-mail do CRM.

     O estado sai da FILA, e não da presença da chave: chave cadastrada com
     domínio não verificado deixava a tela dizendo "ok" enquanto cada e-mail
     voltava 403. O que a equipe precisa ver é quantos saíram, quantos estão
     esperando e por quê. */
  const { estadoDoEmail } = await import("../email");
  const email = await estadoDoEmail().catch(() => null);
  const temResend = !!vars.RESEND_API_KEY;
  fontes.push({
    id: "resend", nome: "Resend · e-mail", tipo: "api",
    configurada: temResend,
    status: !temResend ? "nao_configurada"
      : email?.desistidos ? "erro"
      : email?.pendentes ? "sem_sinal"
      : "ok",
    ultimoEvento: email?.ultimoEnvio ?? null,
    ultimoErro: email?.ultimoErro ?? null,
    erroEm: email?.ultimoErro ? HORAS24() : null,
    eventos24h: email?.enviados ?? 0, recusados24h: email?.desistidos ?? 0,
    detalhe: !temResend
      ? `falta a chave RESEND_API_KEY${email?.pendentes ? ` — ${email.pendentes} e-mail(s) esperando na fila, saem sozinhos quando ela entrar` : " — nenhum e-mail sai até ela entrar"}`
      : [
        `remetente ${email?.remetente ?? "não definido"}`,
        `${email?.enviados ?? 0} enviado(s)`,
        email?.pendentes ? `${email.pendentes} na fila` : null,
        email?.desistidos ? `${email.desistidos} desistiu/desistiram` : null,
      ].filter(Boolean).join(" · "),
  });

  // --- Webhooks: contados a partir dos eventos recebidos. ---
  const porPlataforma = await db().prepare(
    `SELECT platform,
            MAX(CASE WHEN signature_ok = 1 THEN received_at END) AS ultimo,
            SUM(CASE WHEN signature_ok = 1 AND received_at > ? THEN 1 ELSE 0 END) AS ok24,
            SUM(CASE WHEN signature_ok = 0 AND received_at > ? THEN 1 ELSE 0 END) AS recusados24,
            MAX(CASE WHEN error IS NOT NULL THEN received_at END) AS erro_em
     FROM webhook_events GROUP BY platform`,
  ).bind(desde, desde).all<{ platform: string; ultimo: string | null; ok24: number; recusados24: number; erro_em: string | null }>();
  const mapa = new Map(porPlataforma.results.map((r) => [r.platform, r]));

  const webhooks: { id: string; nome: string; segredo: string | undefined; chave: string }[] = [
    { id: "cakto", nome: "Cakto · webhook", segredo: vars.CAKTO_WEBHOOK_SECRET, chave: "CAKTO_WEBHOOK_SECRET" },
    { id: "kirvano", nome: "Kirvano · webhook", segredo: vars.KIRVANO_WEBHOOK_TOKEN, chave: "KIRVANO_WEBHOOK_TOKEN" },
    { id: "tmb", nome: "TMB · webhook", segredo: vars.TMB_WEBHOOK_TOKEN, chave: "TMB_WEBHOOK_TOKEN" },
    { id: "zuptos", nome: "Zuptos · webhook", segredo: vars.ZUPTOS_WEBHOOK_TOKEN, chave: "ZUPTOS_WEBHOOK_TOKEN" },
  ];

  for (const w of webhooks) {
    const d = mapa.get(w.id);
    const ultimoErro = d?.erro_em
      ? await db().prepare("SELECT error FROM webhook_events WHERE platform = ? AND error IS NOT NULL ORDER BY received_at DESC LIMIT 1")
          .bind(w.id).first<{ error: string }>()
      : null;
    fontes.push({
      id: `${w.id}-webhook`, nome: w.nome, tipo: "webhook",
      configurada: !!w.segredo,
      status: !w.segredo ? "nao_configurada"
        : !d?.ultimo ? "sem_sinal"
        : d.ultimo < desde ? "sem_sinal"
        : (d.recusados24 > 0 ? "erro" : "ok"),
      ultimoEvento: d?.ultimo ?? null,
      ultimoErro: ultimoErro?.error ?? (d && d.recusados24 > 0 ? `${d.recusados24} entrega(s) com assinatura inválida` : null),
      erroEm: d?.erro_em ?? null,
      eventos24h: d?.ok24 ?? 0, recusados24h: d?.recusados24 ?? 0,
      detalhe: w.segredo ? "pronto para receber" : `falta preencher ${w.chave} no .dev.vars`,
    });
  }

  // --- Canais de conversa pela Meta: Instagram Direct e WhatsApp. ---
  //
  // Aqui não há tabela: a mensagem entra no documento do CRM. O sinal de vida é
  // o `lastWebhookAt` que o ingestor estampa em `integrations` por operação, e o
  // mais recente entre as operações é o que vale para o painel.
  const { instagram, whatsapp, erro: erroDeConfig } = canalBindings();
  const ultimaConversa = await ultimoWebhookPorCanal();

  for (const c of [
    { id: "instagram", nome: "Instagram Direct", canal: "Instagram", contas: instagram.length, chave: "INSTAGRAM_ACCOUNTS_JSON" },
    { id: "whatsapp", nome: "WhatsApp Cloud API", canal: "WhatsApp", contas: whatsapp.length, chave: "WHATSAPP_ACCOUNTS_JSON" },
  ]) {
    const segredo = !!vars.META_APP_SECRET || (c.id === "instagram" && !!vars.INSTAGRAM_APP_SECRET);
    const configurada = segredo && c.contas > 0;
    const ultimo = ultimaConversa[c.canal] ?? null;
    fontes.push({
      id: c.id, nome: `${c.nome} · webhook`, tipo: "webhook", configurada,
      status: !configurada ? "nao_configurada"
        : !ultimo || ultimo < desde ? "sem_sinal" : "ok",
      ultimoEvento: ultimo, ultimoErro: erroDeConfig, erroEm: null, eventos24h: 0, recusados24h: 0,
      detalhe: !segredo
        ? `falta preencher META_APP_SECRET no .dev.vars`
        : !c.contas
          ? `falta cadastrar a conta em ${c.chave}`
          : ultimo ? `${c.contas} conta(s) ligada(s)` : `${c.contas} conta(s) cadastrada(s); aguardando a primeira mensagem`,
    });
  }

  // --- Relay: a última busca bem-sucedida fica na auditoria. ---
  if (vars.RELAY_URL && vars.RELAY_TOKEN) {
    const ultima = await db().prepare(
      "SELECT at, detail FROM audit_log WHERE action = 'relay.puxar' ORDER BY at DESC LIMIT 1",
    ).first<{ at: string; detail: string | null }>();
    fontes.push({
      id: "relay", nome: "Relay · Vercel", tipo: "api", configurada: true,
      status: "ok",
      ultimoEvento: ultima?.at ?? null, ultimoErro: null, erroEm: null,
      eventos24h: 0, recusados24h: 0,
      // Em frase, não em JSON: o cartão é para ler, não para depurar.
      detalhe: ultima ? emFrase(ultima.detail) : "nenhum evento processado ainda",
    });
  }

  return fontes;
}

/**
 * Última mensagem recebida por canal, lida do documento do CRM.
 *
 * Mensagem de conversa não passa por `webhook_events`: o ingestor estampa a
 * data em `integrations["<operação>::<canal>"].lastWebhookAt`.
 */
async function ultimoWebhookPorCanal(): Promise<Record<string, string>> {
  const row = await db().prepare("SELECT data FROM crm_workspaces WHERE id = 'main'").first<{ data: string }>();
  if (!row) return {};
  try {
    const integracoes = (JSON.parse(row.data) as State).integrations ?? {};
    const saida: Record<string, string> = {};
    for (const valor of Object.values(integracoes)) {
      const canal = valor?.channel, quando = valor?.lastWebhookAt;
      if (!canal || !quando) continue;
      if (!saida[canal] || saida[canal] < quando) saida[canal] = quando;
    }
    return saida;
  } catch { return {}; }
}

/** Última venda vista por plataforma — serve de aviso quando o webhook some. */
export async function ultimaVenda() {
  const { results } = await db().prepare(
    `SELECT platform, MAX(COALESCE(paid_at, created_at)) AS ultima, MAX(synced_at) AS visto_em, COUNT(*) AS total
     FROM sales GROUP BY platform`,
  ).all();
  return results;
}
