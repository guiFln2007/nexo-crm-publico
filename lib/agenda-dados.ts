// Só o que a Agenda precisa do documento, e nada além.
//
// O documento do CRM tem meio megabyte. `context()` lê a linha inteira,
// desmonta com `JSON.parse` e ainda passa por `upgradeState`; depois a rota
// chamava `visibleState`, que CLONA o estado todo para filtrar. Resultado:
// abrir a Agenda custava cerca de dois segundos de servidor para devolver
// nove kilobytes de grade.
//
// Aqui o SQLite faz o recorte. `json_each` percorre o array dentro do próprio
// banco, em C, e devolve só as colunas pedidas — as reuniões do intervalo, os
// cards dessas reuniões e o nome de quem está em cada um. Nada do resto do
// documento atravessa a fronteira para o Worker.
//
// A REGRA DE QUEM VÊ O QUÊ NÃO MUDA: é a mesma `veLead` que o CRM inteiro
// usa, aplicada aqui aos mesmos campos. O que muda é de onde os campos vêm.

import { env } from "cloudflare:workers";
import { assert, naLixeira, veLead } from "@/lib/crm";
import { atorDoPedido } from "@/lib/quem-pede";
import { DURACAO_CALL } from "@/lib/agenda";
import { authUser } from "@/lib/server";
import type { Actor, Deal, Member, State } from "@/lib/crm";

/** Uma reunião, com o mínimo para desenhar o bloco na grade. */
export type ReuniaoMinima = {
  id: string; dealId: string; ownerId: string;
  start: string; duration: number; status: string;
};
/** O card, com o que a regra de visibilidade pergunta — e só isso. */
export type CardMinimo = Pick<Deal, "id" | "project" | "stage" | "sdrId" | "ownerId" | "closerId" | "contactId">
  & { deletedAt?: string };

const texto = (v: unknown) => (v == null ? "" : String(v));
/** A data (AAAA-MM-DD) `n` dias depois, sem passar por fuso nenhum. */
const somaDias = (d: string, n: number) =>
  new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * O ator e as peças da agenda, sem abrir o documento.
 *
 * Devolve exatamente o que a rota usa: quem pede, os membros (para saber quem
 * é closer), os projetos, as reuniões do intervalo e os cards delas.
 */
export async function agendaMinima(request: Request, de: string, ate: string) {
  /* Os tempos de cada etapa viajam na resposta quando se pede `?tempos=1`.
     Sem isso, "a Agenda demora dois segundos" não diz se o tempo está na
     sessão, no documento ou na rede — e a primeira tentativa de acelerar
     otimizou a parte errada. */
  const marcos: Record<string, number> = {};
  const t = (nome: string, inicio: number) => { marcos[nome] = Math.round(performance.now() - inicio); };
  let t0 = performance.now();

  const auth = await authUser(request);
  t("sessao", t0);
  if (!auth) throw new Error("AUTH_REQUIRED");
  assert(env.DB, "Banco de dados indisponível.");
  t0 = performance.now();

  /* AS DUAS NUMA IDA SÓ.
     Cada viagem ao D1 custa uns 120 ms de latência — mais do que a consulta
     em si. Separadas, isto eram 250 ms; no mesmo `batch`, 130 ms. As duas são
     independentes, então nada se perde em juntá-las. */
  const [resCabeca, resReunioes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT owner_id,
              json_extract(data, '$.members')  AS members,
              json_extract(data, '$.projects') AS projects,
              json_extract(data, '$.settings') AS settings
         FROM crm_workspaces WHERE id = 'main'`,
    ),
    /* As reuniões do intervalo, filtradas DENTRO do banco: sem isto viriam as
       de todos os meses já marcados. O `start` é ISO, então comparar texto é
       comparar instante.

       UM DIA DE FOLGA EM CADA PONTA, e não por precaução: `de` e `ate` são
       datas de BRASÍLIA e `start` é UTC, três horas à frente. A call das 22:00
       de uma terça é gravada como quarta 01:00Z — com o teto em
       `${ate}T23:59:59Z` ela caía fora do intervalo e simplesmente não era
       desenhada na grade. É o buraco que só aparece depois das 21h, que é
       justamente o horário que esta leva passou a liberar. */
    env.DB.prepare(
      `SELECT json_extract(value, '$.id')       AS id,
              json_extract(value, '$.dealId')   AS dealId,
              json_extract(value, '$.ownerId')  AS ownerId,
              json_extract(value, '$.start')    AS start,
              json_extract(value, '$.duration') AS duration,
              json_extract(value, '$.status')   AS status
         FROM crm_workspaces, json_each(crm_workspaces.data, '$.meetings')
        WHERE crm_workspaces.id = 'main'
          AND json_extract(value, '$.start') >= ?
          AND json_extract(value, '$.start') <= ?`,
    ).bind(`${somaDias(de, -1)}T00:00:00.000Z`, `${somaDias(ate, 1)}T23:59:59.999Z`),
  ]);

  const cabeca = (resCabeca.results as { owner_id: string; members: string; projects: string; settings: string }[])[0];
  assert(cabeca, "Não foi possível abrir o workspace.");
  const reunioes = resReunioes.results as Record<string, unknown>[];

  t("cabecaEReunioes", t0);
  t0 = performance.now();
  const members = JSON.parse(cabeca.members || "[]") as Member[];
  const projects = JSON.parse(cabeca.projects || "[]") as string[];
  const settings = JSON.parse(cabeca.settings || "{}") as State["settings"];
  const { actor, verComo } = atorDoPedido(request, auth, { members, projects, settings });
  t0 = performance.now();
  const meetings: ReuniaoMinima[] = reunioes.map((m) => ({
    id: texto(m.id), dealId: texto(m.dealId), ownerId: texto(m.ownerId),
    start: texto(m.start), duration: Number(m.duration) || DURACAO_CALL, status: texto(m.status),
  }));

  /* Os cards dessas reuniões, e só eles. Com nenhuma reunião no intervalo não
     há nada a perguntar — e uma cláusula `IN ()` vazia é erro de SQL. */
  const idsDeals = [...new Set(meetings.map((m) => m.dealId).filter(Boolean))];
  let deals: CardMinimo[] = [];
  let nomes = new Map<string, string>();
  if (idsDeals.length) {
    const marcas = idsDeals.map(() => "?").join(",");
    /* Os cards e os nomes na MESMA ida. O nome sai de um `json_each` em
       `contacts` cruzado com os cards do intervalo: fazer as duas consultas
       em sequência custava uma viagem a mais só para trocar uma lista de ids
       de uma para a outra. */
    const [resCards, resContatos] = await env.DB.batch([
      env.DB.prepare(
      `SELECT json_extract(value, '$.id')        AS id,
              json_extract(value, '$.project')   AS project,
              json_extract(value, '$.stage')     AS stage,
              json_extract(value, '$.sdrId')     AS sdrId,
              json_extract(value, '$.ownerId')   AS ownerId,
              json_extract(value, '$.closerId')  AS closerId,
              json_extract(value, '$.contactId') AS contactId,
              json_extract(value, '$.deletedAt') AS deletedAt
         FROM crm_workspaces, json_each(crm_workspaces.data, '$.deals')
        WHERE crm_workspaces.id = 'main' AND json_extract(value, '$.id') IN (${marcas})`,
      ).bind(...idsDeals),
      env.DB.prepare(
        `SELECT json_extract(c.value, '$.id')   AS id,
                json_extract(c.value, '$.name') AS name
           FROM crm_workspaces w, json_each(w.data, '$.contacts') c
          WHERE w.id = 'main'
            AND json_extract(c.value, '$.id') IN (
              SELECT json_extract(d.value, '$.contactId')
                FROM crm_workspaces w2, json_each(w2.data, '$.deals') d
               WHERE w2.id = 'main' AND json_extract(d.value, '$.id') IN (${marcas}))`,
      ).bind(...idsDeals),
    ]);
    const cards = resCards.results as Record<string, unknown>[];
    const contatos = new Map((resContatos.results as Record<string, unknown>[])
      .map((c) => [texto(c.id), texto(c.name)]));

    deals = cards.map((d) => ({
      id: texto(d.id), project: texto(d.project), stage: texto(d.stage) as Deal["stage"],
      sdrId: texto(d.sdrId), ownerId: texto(d.ownerId), closerId: texto(d.closerId),
      contactId: texto(d.contactId),
      ...(d.deletedAt ? { deletedAt: texto(d.deletedAt) } : {}),
    }));
    nomes = contatos;
  }

  t("cards", t0);
  return { actor, verComo, members, projects, settings, meetings, deals, nomes, ownerId: cabeca.owner_id, marcos };
}

/**
 * As reuniões que esta pessoa pode ver, pela regra de sempre.
 *
 * É a mesma pergunta que `visibleState` responde — card visível, card fora da
 * lixeira —, feita sem clonar o documento inteiro para chegar nela.
 */
export function reunioesVisiveis(meetings: ReuniaoMinima[], deals: CardMinimo[], actor: Actor) {
  const porId = new Map(deals.map((d) => [d.id, d]));
  return meetings.filter((m) => {
    const d = porId.get(m.dealId);
    return !!d && !naLixeira(d as Deal) && veLead(d as Deal, actor);
  });
}

/**
 * A ocupação: bloco de tempo, sem lead e sem nome.
 *
 * Vai para todo mundo de propósito — quem marca call precisa saber que o
 * horário do closer está tomado, mesmo quando a call é de um lead que não é
 * dele. Por isso aqui não entra `veLead`: entra só "o card existe e não está
 * na lixeira".
 */
export function ocupacaoDe(meetings: ReuniaoMinima[], deals: CardMinimo[], idsCloser: string[]) {
  const porId = new Map(deals.map((d) => [d.id, d]));
  return meetings
    .filter((m) => m.status === "Agendada" && idsCloser.includes(m.ownerId))
    .filter((m) => {
      const d = porId.get(m.dealId);
      return !!d && !naLixeira(d as Deal);
    })
    .map((m) => ({ ownerId: m.ownerId, start: m.start, duration: m.duration }));
}
