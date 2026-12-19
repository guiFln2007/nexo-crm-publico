// Rotina diária: puxa os últimos dias das plataformas, corrige o que o webhook
// perdeu e atualiza o pipeline de mentoria.
//
// Roda sem requisição HTTP, então não passa pelo `context()` — fala direto com
// o workspace 'main', usando a mesma comparação de revisão para não atropelar
// quem estiver editando na mesma hora.
import { env } from "cloudflare:workers";
import { db } from "../d1";
import { upgradeState } from "../operations";
import type { State } from "../crm";
import { audit } from "../auth";
import { gravarVinculos, montarPipelineMentoria, type ResultadoPipeline } from "./pipeline";
import { importCakto, importTmb, importTmbRecentes, msg, reconciliarEstornos, reconcile, syncProducts } from "./sincronizar";

const AUTOR = "cron";

async function atualizarPipeline(): Promise<ResultadoPipeline | { erro: string }> {
  try {
    const row = await db().prepare("SELECT owner_id, data, revision FROM crm_workspaces WHERE id = 'main'")
      .first<{ owner_id: string; data: string; revision: number }>();
    // Workspace ainda não aberto por ninguém: não há o que atualizar.
    if (!row) return { desarquivados: 0, criados: 0, vinculados: 0, jaExistiam: 0, contatosNovos: 0, financeiroAtualizado: 0, removidos: 0, aguardando: 0 };

    const estado = upgradeState(JSON.parse(row.data) as State, row.owner_id);
    const { state, resultado, vinculos } = await montarPipelineMentoria(estado, row.owner_id);
    const mudou = vinculos.length > 0 || resultado.removidos > 0 || resultado.financeiroAtualizado > 0 || resultado.desarquivados > 0;
    if (!mudou) return resultado;

    const r = await db().prepare(
      "UPDATE crm_workspaces SET data = ?, revision = revision + 1, updated_at = ? WHERE id = 'main' AND revision = ?",
    ).bind(JSON.stringify(state), new Date().toISOString(), row.revision).run();
    // Edição simultânea: desiste em silêncio, a próxima rodada pega.
    if (r.meta.changes !== 1) return { erro: "documento alterado em outra sessão; nada gravado" };
    await gravarVinculos(vinculos);
    return resultado;
  } catch (e) { return { erro: msg(e) }; }
}

/**
 * Preenche o @ dos contatos do Instagram que entraram sem nome.
 *
 * Fica no cron porque o token chega sozinho, sem ninguém avisar o CRM: no
 * primeiro ciclo depois de o cofre ter o token, os 118 contatos provisórios
 * começam a virar @ sem ninguém apertar nada.
 */
export async function resolverNomesInstagram() {
  const { resolverNomes } = await import("./instagram-nomes");
  const row = await db().prepare("SELECT owner_id, data, revision FROM crm_workspaces WHERE id = 'main'")
    .first<{ owner_id: string; data: string; revision: number }>();
  if (!row) return { pulado: "workspace vazio" };

  const estado = upgradeState(JSON.parse(row.data) as State, row.owner_id);
  const { state, resultado } = await resolverNomes(estado);
  if (!resultado.resolvidos) return resultado;

  const r = await db().prepare(
    "UPDATE crm_workspaces SET data = ?, revision = revision + 1, updated_at = ? WHERE id = 'main' AND revision = ?",
  ).bind(JSON.stringify(state), new Date().toISOString(), row.revision).run();
  if (r.meta.changes !== 1) return { ...resultado, nota: "documento mudou durante a rodada" };
  return resultado;
}

/**
 * Rodízio de leads, se estiver ligado. Roda junto com a busca no relay (a cada
 * minuto) porque o combinado é minuto, não hora.
 *
 * Desligado, não lê nem grava nada: uma consulta por minuto para um recurso que
 * ninguém pediu é desperdício.
 */
export async function rodarRodizioDeLeads() {
  const { calcularRodizio, aplicarRodizio, RODIZIO_PADRAO } = await import("../rodizio");
  const row = await db().prepare("SELECT owner_id, data, revision FROM crm_workspaces WHERE id = 'main'")
    .first<{ owner_id: string; data: string; revision: number }>();
  if (!row) return { pulado: "workspace vazio" };

  const estado = upgradeState(JSON.parse(row.data) as State, row.owner_id);
  const config = estado.rodizioLeads ?? RODIZIO_PADRAO;
  if (!config.ativo) return { ligado: false };

  const passagens = calcularRodizio(estado, config);
  if (!passagens.length) return { ligado: true, passagens: 0 };

  const novo = aplicarRodizio(estado, passagens);
  const r = await db().prepare(
    "UPDATE crm_workspaces SET data = ?, revision = revision + 1, updated_at = ? WHERE id = 'main' AND revision = ?",
  ).bind(JSON.stringify(novo), new Date().toISOString(), row.revision).run();
  // Alguém salvou no meio: a próxima rodada pega, e é daqui a um minuto.
  if (r.meta.changes !== 1) return { ligado: true, passagens: 0, nota: "documento mudou durante a rodada" };
  return { ligado: true, passagens: passagens.length };
}

/**
 * Primeira página da TMB. Roda a cada minuto, junto da fila do relay.
 *
 * A venda da TMB chegava a esperar 15 minutos: o webhook deles ainda não está
 * cadastrado e a reconciliação roda uma vez por dia. É uma chamada de API por
 * rodada, e o upsert tem `WHERE` campo a campo — rodada sem venda nova não
 * escreve linha nenhuma no D1, que é o que cobra.
 *
 * Quando o webhook da TMB estiver cadastrado, isto passa a ser rede de
 * segurança em vez de caminho principal. Continua valendo: a TMB não reenvia
 * webhook, então resposta não-2xx some sem aviso.
 */
async function sondarTmb(): Promise<Record<string, unknown>> {
  if (!(env as unknown as Record<string, string | undefined>).TMB_TOKEN) return { pulado: "TMB_TOKEN ausente" };
  try {
    const r = await importTmbRecentes(AUTOR);
    if (r.created) await atualizarPipeline();
    return r as unknown as Record<string, unknown>;
  } catch (e) { return { erro: msg(e) }; }
}

/**
 * Rodada curta, a cada 15 minutos: as duas plataformas, últimas 48h.
 *
 * A Cakto reenvia webhook só em falha de rede e a TMB não reenvia nunca, então
 * resposta não-2xx some sem aviso. Esta varredura é a rede de segurança.
 *
 * A TMB entra aqui, e não só na diária, porque uma venda dela chegava a
 * esperar 24h: o webhook dela ainda não está cadastrado e a reconciliação roda
 * uma vez por dia. São 91 pedidos no total, uma chamada só — custa nada.
 */
export async function rodarBuscaRapida() {
  const desde = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const saida: Record<string, unknown> = {};
  let novas = 0;

  try {
    const r = await importCakto(AUTOR, desde);
    saida.cakto = r; novas += r.created;
  } catch (e) { saida.cakto = { erro: msg(e) }; }

  if ((env as unknown as Record<string, string | undefined>).TMB_TOKEN) {
    try {
      const r = await importTmb(AUTOR, desde);
      saida.tmb = r; novas += r.created;
    } catch (e) { saida.tmb = { erro: msg(e) }; }
  }

  // Mentoria nova vira card na hora; o resto fica só em Compradores.
  if (novas) saida.pipeline = await atualizarPipeline();
  // Contato do Instagram que ainda está com nome provisório: resolve o @ agora
  // que (talvez) haja token. Sem token, devolve "pulado" e não custa nada.
  try { saida.nomesInstagram = await resolverNomesInstagram(); } catch (e) { saida.nomesInstagram = { erro: msg(e) }; }
  return saida;
}

/** Uma rodada completa. Cada etapa falha isolada, sem derrubar as outras. */
export async function rodarReconciliacaoDiaria(dias = 7) {
  const inicio = Date.now();
  const saida: Record<string, unknown> = { dias };

  try { saida.produtos = await syncProducts(AUTOR); } catch (e) { saida.produtos = { erro: msg(e) }; }
  saida.plataformas = await reconcile(AUTOR, dias);
  // Reembolso e chargeback de venda antiga: a busca é por status, não por data.
  try { saida.estornos = await reconciliarEstornos(AUTOR); } catch (e) { saida.estornos = { erro: msg(e) }; }
  saida.pipeline = await atualizarPipeline();
  saida.segundos = Math.round((Date.now() - inicio) / 1000);

  await audit(null, "cron.reconciliacao", undefined, undefined, saida);
  return saida;
}

/**
 * Escolhe e roda a rotina de um cron. Mora aqui porque tem dois chamadores: o
 * `scheduled` do Worker (que é como a Cloudflare dispara em produção) e a rota
 * `/api/cron` (que é como o agendador dispara na máquina local).
 *
 * Por que a rota existe: com `assets` configurado no wrangler — e a build do
 * CRM configura —, o endpoint `/cdn-cgi/handler/scheduled` do wrangler dev não
 * chega ao Worker e responde 500. Foi o que deixou o CRM 20h sem importar nada
 * em 17/11. `run_worker_first` não resolve: o `/cdn-cgi/*` é interceptado
 * antes do roteamento de assets.
 */
export async function rodarRotinaDeCron(cron: string, dias = 7) {
  const { puxarDoRelay, relayConfigurado } = await import("./relay");
  // `dias` só serve para conferência manual (quero saber se o CRM bate com a
  // plataforma nos últimos 30). O cron da Cloudflare não passa nada e continua
  // nos 7 dias de sempre: varrer 30 dias de hora em hora seria pagar caro por
  // dado que já está aqui.
  if (cron === "0 9 * * *") return { rotina: "reconciliação diária", saida: await rodarReconciliacaoDiaria(dias) };
  /* 01:00 UTC é 22:00 em Brasília. O resumo do dia sai daqui, e não do cron de
     um minuto com uma checagem de hora dentro: hora conferida em código é hora
     que erra na virada do fuso, e a Cloudflare já sabe disparar no horário. */
  if (cron === "0 1 * * *") {
    const { mandarResumoDiario } = await import("../resumo-diario");
    return { rotina: "resumo das 22h", saida: await mandarResumoDiario() };
  }
  if (cron === "*/15 * * * *") return { rotina: "busca rápida", saida: await rodarBuscaRapida() };
  if (cron === "*/2 * * * *") return { rotina: "tmb recentes", saida: await sondarTmb() };
  // Minuto: a fila do relay, a TMB e o rodízio. A TMB entra aqui para a venda
  // dela aparecer em até um minuto, igual à da Cakto, que chega por webhook.
  const relay = relayConfigurado() ? await puxarDoRelay() : { pulado: "relay não configurado" };
  const tmb = await sondarTmb();
  let rodizio: unknown;
  try { rodizio = await rodarRodizioDeLeads(); } catch (e) { rodizio = { erro: msg(e) }; }
  /* O e-mail entra no cron de um minuto por duas razões: o lembrete de meia
     hora precisa de resolução de minutos, e a fila de pendentes precisa de
     alguma rodada que a drene. As duas leem tabela pequena e indexada — no
     minuto normal, nenhuma linha volta. Nenhuma delas pode derrubar o relay,
     que é quem traz venda. */
  let lembretes: unknown, emails: unknown, liberacoes: unknown;
  try {
    const { mandarLembretes } = await import("../lembretes");
    const host = (env as unknown as Record<string, string | undefined>).APP_PUBLIC_HOST || "nexo-crm.nexoborba.workers.dev";
    lembretes = await mandarLembretes(host);
  } catch (e) { lembretes = { erro: msg(e) }; }
  try {
    const { drenarFila } = await import("../email");
    emails = await drenarFila();
  } catch (e) { emails = { erro: msg(e) }; }
  /* A liberação de acesso entra no minuto pelo mesmo motivo do e-mail: a fila
     precisa de alguma rodada que a drene, e quem acabou de pagar está olhando
     a caixa de entrada. Tabela pequena e indexada — no minuto normal, nenhuma
     linha volta. Não pode derrubar o relay, que é quem traz venda. */
  try {
    const { drenarLiberacoes } = await import("./liberar-mentoria");
    liberacoes = await drenarLiberacoes();
  } catch (e) { liberacoes = { erro: msg(e) }; }
  return { rotina: "relay", saida: { ...relay, tmb, rodizio, lembretes, emails, liberacoes } };
}
