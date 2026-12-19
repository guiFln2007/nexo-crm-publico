// A agenda do intervalo que está na tela.
//
// **Só o intervalo visível.** A semana que o calendário desenha são sete dias;
// buscar o ano inteiro para mostrar cinco colunas é a leitura que derrubou o
// banco em 20/11. Regras e exceções vêm por `WHERE`, com índice.
//
// O que cada um vê continua valendo: as calls saem do documento já filtrado
// (`visibleState`), então o SDR enxerga as suas e o closer as dele. O que vai
// para todo mundo é a OCUPAÇÃO — bloco de tempo sem dado nenhum do lead —,
// porque sem ela ninguém consegue marcar sem esbarrar no colega.
import { userFromRequest } from "@/lib/auth";
import { context } from "@/lib/server";
import { db } from "@/lib/d1";
import { funcaoDe } from "@/lib/crm";
import { agendaMinima, ocupacaoDe, reunioesVisiveis } from "@/lib/agenda-dados";
import { podeVerTela } from "@/lib/telas";
import { DATA_VALIDA, HORA_FIM_VALIDA, HORA_VALIDA, conflita, fatiarNaMeiaNoite, janelasDoDia, minutos, subtrair, unir, type Excecao, type Regra } from "@/lib/agenda-regras";
import { diaEmBrasilia } from "@/lib/agenda";
import { INDICE_HISTORICO, TABELA_HISTORICO, desfazer, listar, mesmoRetrato, registrar, retratar } from "@/lib/agenda-historico";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });
const DIA = 86_400_000;
const soData = (v: string | null) => (DATA_VALIDA.test(v ?? "") ? (v as string) : null);
const somaDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);

const TABELAS = [
  `CREATE TABLE IF NOT EXISTS agenda_regras (id TEXT PRIMARY KEY, member_id TEXT NOT NULL, dia INTEGER NOT NULL,
    inicio TEXT NOT NULL, fim TEXT NOT NULL, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS agenda_excecoes (id TEXT PRIMARY KEY, member_id TEXT NOT NULL, data TEXT NOT NULL,
    tipo TEXT NOT NULL, inicio TEXT, fim TEXT, criado_em TEXT NOT NULL)`,
  TABELA_HISTORICO,
  INDICE_HISTORICO,
];
/* Uma vez por isolate, e numa ida só. Isto rodava a cada GET e a cada POST,
   um `await` por comando: com o histórico seriam quatro viagens ao D1 (de
   120 a 260 ms cada) antes de a rota começar a trabalhar. A tabela não
   desaparece entre duas chamadas do mesmo isolate. */
let tabelasProntas = false;
async function garantirTabelas() {
  if (tabelasProntas) return;
  await db().batch(TABELAS.map((t) => db().prepare(t)));
  tabelasProntas = true;
}

type Linha = { id: string; member_id: string; dia: number; inicio: string; fim: string };
type LinhaE = { id: string; member_id: string; data: string; tipo: string; inicio: string | null; fim: string | null };

const comoRegra = (r: Linha): Regra => ({ id: r.id, memberId: r.member_id, dia: Number(r.dia), inicio: r.inicio, fim: r.fim });
const comoExcecao = (e: LinhaE): Excecao => ({
  id: e.id, memberId: e.member_id, data: e.data,
  tipo: e.tipo === "bloqueado" ? "bloqueado" : "livre", inicio: e.inicio, fim: e.fim,
});

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  await garantirTabelas();

  const url = new URL(request.url);
  const hoje = diaEmBrasilia(new Date()).data;
  const de = soData(url.searchParams.get("de")) ?? hoje;
  const ate = soData(url.searchParams.get("ate")) ?? somaDias(de, 6);
  // Trinta e um dias é o mês inteiro na visão de mês. Mais do que isso é
  // alguém montando um pedido na mão.
  if (Date.parse(ate) - Date.parse(de) > 31 * DIA) return json({ error: "Intervalo grande demais." }, 400);

  /* LEITURA ENXUTA. Antes esta rota chamava `context()` (documento inteiro,
     `JSON.parse`, `upgradeState`) e depois `visibleState` (que clona o estado
     todo): dois segundos de servidor para devolver nove kilobytes. Agora o
     recorte é feito pelo SQLite e só as reuniões do intervalo, os cards delas
     e os nomes atravessam para cá. A regra de quem vê o quê é a mesma. */
  let dados;
  try { dados = await agendaMinima(request, de, ate); }
  catch (e) {
    const msg = (e as Error).message;
    if (msg === "AUTH_REQUIRED") return json({ error: "Faça login." }, 401);
    return json({ error: msg || "Não foi possível abrir a agenda." }, 500);
  }
  const { actor, members, meetings, deals, nomes } = dados;

  // O gate de tela continua valendo: esconder o item do menu não fecha o
  // endereço do endpoint.
  if (!podeVerTela("agenda", actor)) return json({ error: "Sem acesso a esta tela." }, 403);

  const closers = members.filter((m) => m.active && funcaoDe(m) === "Closer")
    .map((m) => ({ id: m.id, nome: m.name }));

  // Quem não é dono só puxa a agenda de alguém da operação dele; o filtro de
  // quem APARECE é o de sempre.
  const pedido = url.searchParams.get("closerId") || "";
  const ids = pedido && closers.some((x) => x.id === pedido) ? [pedido] : closers.map((x) => x.id);
  if (!ids.length) return json({ de, ate, closers, regras: [], excecoes: [], calls: [], ocupacao: [], dias: [] });

  const inicioSql = performance.now();
  const marcas = ids.map(() => "?").join(",");
  // As duas juntas: cada viagem ao D1 custa mais latência do que a consulta.
  const [resRegras, resExcecoes] = await db().batch([
    db().prepare(
      `SELECT id, member_id, dia, inicio, fim FROM agenda_regras WHERE member_id IN (${marcas})`,
    ).bind(...ids),
    db().prepare(
      `SELECT id, member_id, data, tipo, inicio, fim FROM agenda_excecoes
        WHERE member_id IN (${marcas}) AND data >= ? AND data <= ?`,
    ).bind(...ids, de, ate),
  ]);
  const regras = resRegras.results as Linha[];
  const excecoes = resExcecoes.results as LinhaE[];

  // Calls: as que a pessoa pode ver, pelo filtro de sempre (`veLead`).
  const calls = reunioesVisiveis(meetings, deals, actor).map((m) => {
    const d = deals.find((x) => x.id === m.dealId);
    return {
      id: m.id, dealId: m.dealId, closerId: m.ownerId, start: m.start, duration: m.duration,
      status: m.status, titulo: (d && nomes.get(d.contactId)) || "Lead", etapa: d?.stage ?? "scheduled",
    };
  });

  // Ocupação: de todo mundo, sem nome, sem lead, sem nada.
  const ocupacao = ocupacaoDe(meetings, deals, ids);

  const janelasPorDia: Record<string, Record<string, { inicio: string; fim: string }[]>> = {};
  for (let d = de; d <= ate; d = somaDias(d, 1)) {
    const diaDaSemana = new Date(`${d}T12:00:00Z`).getUTCDay();
    janelasPorDia[d] = {};
    for (const id of ids) {
      janelasPorDia[d][id] = janelasDoDia({
        diaDaSemana, data: d,
        regras: regras.filter((r) => r.member_id === id).map(comoRegra),
        excecoes: excecoes.filter((e) => e.member_id === id).map(comoExcecao),
      });
    }
  }

  const eu = members.find((m) => m.id === actor.id);
  return json({
    de, ate, hoje, closers,
    souDono: actor.isOwner, souCloser: !!eu && funcaoDe(eu) === "Closer", meuId: actor.id,
    regras: regras.map(comoRegra), excecoes: excecoes.map(comoExcecao),
    janelasPorDia, calls, ocupacao,
    /* A GRADE é o dia INTEIRO, 00:00 às 24:00.
       Era 07:00–22:00 e antes disso vinha do expediente do workspace — e nos
       dois casos a tela decidia por quem atende: quem trabalha de madrugada ou
       fecha call às 23h não conseguia marcar o próprio horário. A tela abre
       rolada nas 07h, que é onde o dia costuma começar, e rola para o resto.
       O expediente continua existindo só como informação. */
    grade: { de: "00:00", ate: "24:00" },
    expediente: { de: dados.settings?.workingStart || "09:00", ate: dados.settings?.workingEnd || "18:00" },
    // Diagnóstico sob demanda: `?tempos=1` conta onde o tempo foi.
    ...(url.searchParams.get("tempos") === "1"
      ? { tempos: { ...dados.marcos, regrasExcecoes: Math.round(performance.now() - inicioSql) } }
      : {}),
  });
}

// ---------------------------------------------------------------------------
// Edição: só a própria agenda, ou qualquer uma se for o dono.
// ---------------------------------------------------------------------------
export async function POST(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  const c = await context(request);
  const origem = request.headers.get("origin");
  if (!origem || origem !== new URL(request.url).origin) return json({ error: "Origem da solicitação inválida." }, 400);
  await garantirTabelas();

  let p: Record<string, unknown>;
  try { p = (await request.json()) as Record<string, unknown>; }
  catch { return json({ error: "Corpo não é JSON." }, 400); }

  const alvo = String(p.memberId || c.actor.id);
  if (alvo !== c.actor.id && !c.actor.isOwner) return json({ error: "Você só edita a sua agenda." }, 403);
  const membro = c.state.members.find((m) => m.id === alvo && m.active);
  if (!membro) return json({ error: "Pessoa não encontrada na equipe." }, 404);

  const acao = String(p.acao || "");
  const agora = new Date().toISOString();

  // --- regra semanal -------------------------------------------------------
  if (acao === "regra.criar") {
    const dia = Number(p.dia);
    const inicio = String(p.inicio ?? ""), fim = String(p.fim ?? "");
    if (!Number.isInteger(dia) || dia < 0 || dia > 6) return json({ error: "Dia inválido." }, 400);
    if (!HORA_VALIDA.test(inicio) || !HORA_FIM_VALIDA.test(fim)) return json({ error: "Horário inválido. Use HH:MM." }, 400);
    if (minutos(fim) === minutos(inicio)) return json({ error: "O fim tem de vir depois do início." }, 400);

    /* FIM MENOR QUE O INÍCIO é a faixa que atravessa a meia-noite, e não erro:
       "terça 22:00 às 03:00" vira terça 22–24 e quarta 00–03. Cada pedaço é
       uma regra de um dia, que é o que o resto do CRM sabe ler. */
    const pedacos = fatiarNaMeiaNoite(inicio, fim).map((t) => ({ ...t, dia: (dia + t.diasDepois) % 7 }));
    for (const t of pedacos) {
      const { results } = await db().prepare("SELECT inicio, fim FROM agenda_regras WHERE member_id = ? AND dia = ?")
        .bind(alvo, t.dia).all<{ inicio: string; fim: string }>();
      if (conflita({ inicio: t.inicio, fim: t.fim }, results)) {
        return json({ error: "Esta faixa encosta em outra já cadastrada neste dia." }, 409);
      }
    }
    for (const t of pedacos) {
      await db().prepare("INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), alvo, t.dia, t.inicio, t.fim, agora).run();
    }
    return json({ ok: true, pedacos: pedacos.length });
  }

  if (acao === "regra.remover") {
    const r = await db().prepare("DELETE FROM agenda_regras WHERE id = ? AND member_id = ?")
      .bind(String(p.id ?? ""), alvo).run();
    return json({ ok: (r.meta.changes ?? 0) > 0 });
  }

  // --- exceção de um dia ---------------------------------------------------
  if (acao === "excecao.criar") {
    const data = soData(String(p.data ?? ""));
    if (!data) return json({ error: "Data inválida." }, 400);
    const tipo = p.tipo === "bloqueado" ? "bloqueado" : "livre";
    const temHora = p.inicio != null && p.inicio !== "";
    const inicio = temHora ? String(p.inicio) : null;
    const fim = temHora ? String(p.fim ?? "") : null;
    if (temHora) {
      if (!HORA_VALIDA.test(inicio!) || !HORA_FIM_VALIDA.test(fim!)) return json({ error: "Horário inválido. Use HH:MM." }, 400);
      if (minutos(fim!) === minutos(inicio!)) return json({ error: "O fim tem de vir depois do início." }, 400);
    }
    // Bloquear o dia todo substitui qualquer exceção daquele dia: duas regras
    // dizendo coisas diferentes sobre a mesma data é o que confunde depois.
    if (tipo === "bloqueado" && !temHora) {
      await db().prepare("DELETE FROM agenda_excecoes WHERE member_id = ? AND data = ?").bind(alvo, data).run();
    }
    // Atravessando a meia-noite, a exceção vale em DUAS datas: a noite de hoje
    // e a madrugada de amanhã.
    const pedacos = temHora
      ? fatiarNaMeiaNoite(inicio!, fim!).map((t) => ({ data: somaDias(data, t.diasDepois), inicio: t.inicio, fim: t.fim }))
      : [{ data, inicio: null as string | null, fim: null as string | null }];
    for (const t of pedacos) {
      await db().prepare("INSERT INTO agenda_excecoes (id,member_id,data,tipo,inicio,fim,criado_em) VALUES (?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), alvo, t.data, tipo, t.inicio, t.fim, agora).run();
    }
    return json({ ok: true, pedacos: pedacos.length });
  }

  if (acao === "excecao.remover") {
    const r = await db().prepare("DELETE FROM agenda_excecoes WHERE id = ? AND member_id = ?")
      .bind(String(p.id ?? ""), alvo).run();
    return json({ ok: (r.meta.changes ?? 0) > 0 });
  }

  /* --- um gesto da grade -------------------------------------------------
     Clicar (ou arrastar) na grade manda UMA faixa e um verbo: ligar ou
     desligar. A conta de conjuntos é feita aqui, e o dia da semana inteiro é
     reescrito de uma vez — antes a tela emitia três requisições por clique
     (remover a regra, recriar a ponta de antes, recriar a ponta de depois) e
     um erro no meio deixava o closer sem a faixa que ele já tinha. */
  if (acao === "disponibilidade.aplicar") {
    const data = soData(String(p.data ?? ""));
    const inicio = String(p.inicio ?? ""), fim = String(p.fim ?? "");
    const ligar = p.ligar !== false;
    const repetir = p.repetir !== false;
    if (!data) return json({ error: "Data inválida." }, 400);
    if (!HORA_VALIDA.test(inicio) || !HORA_FIM_VALIDA.test(fim)) return json({ error: "Horário inválido. Use HH:MM." }, 400);
    /* FIM MENOR QUE O INÍCIO não é erro: é a faixa que ATRAVESSA A MEIA-NOITE,
       "22:00 às 03:00", que é como quem atende de madrugada descreve o próprio
       horário. O que continua sendo erro é fim IGUAL ao início, que não é
       faixa nenhuma. */
    if (minutos(fim) === minutos(inicio)) return json({ error: "O fim tem de vir depois do início." }, 400);

    /* A faixa é partida na porta da meia-noite e cada pedaço segue o caminho
       de sempre, no SEU dia: terça 22–24 e quarta 00–03. Nada aqui sabe de
       "fim no dia seguinte", e por isso `unir`, `subtrair`, a grade, as
       pílulas do SDR e o histórico continuam valendo sem exceção.

       Cada pedaço ganha a SUA linha de histórico, porque o retrato que o
       desfazer repõe é de um dia da semana e uma data: uma linha só não
       conseguiria devolver as duas pontas. */
    const pedacos = fatiarNaMeiaNoite(inicio, fim);
    const faixaToda = pedacos.length > 1 ? `${inicio}–${fim}` : "";

    for (const t of pedacos) {
      const dataDoPedaco = somaDias(data, t.diasDepois);
      const diaSemana = new Date(`${dataDoPedaco}T12:00:00Z`).getUTCDay();
      const faixa = { inicio: t.inicio, fim: t.fim };
      /* O retrato de antes, lido numa ida só. Ele serve a duas coisas: a conta
         de conjuntos (que já precisava das regras do dia) e o histórico, que
         guarda o estado anterior inteiro para poder repor. */
      const antes = await retratar(alvo, diaSemana, dataDoPedaco);

      if (repetir) {
        const atuais = antes.regras.map((r) => ({ inicio: r.inicio, fim: r.fim }));
        const novas = ligar ? unir([...atuais, faixa]) : subtrair(atuais, [faixa]);
        // Escrever sem necessidade é o que cobra no D1: se a conta deu no mesmo,
        // nada é gravado.
        const igual = novas.length === atuais.length
          && unir(atuais).every((f, i) => novas[i] && novas[i].inicio === f.inicio && novas[i].fim === f.fim);
        if (!igual) {
          await db().prepare("DELETE FROM agenda_regras WHERE member_id = ? AND dia = ?").bind(alvo, diaSemana).run();
          for (const f of novas) {
            await db().prepare("INSERT INTO agenda_regras (id,member_id,dia,inicio,fim,criado_em) VALUES (?,?,?,?,?,?)")
              .bind(crypto.randomUUID(), alvo, diaSemana, f.inicio, f.fim, agora).run();
          }
        }
        /* Faixa que o closer liga na regra semanal não pode continuar bloqueada
           por uma exceção daquele dia: o clique dele é a última palavra. */
        if (ligar) {
          await db().prepare(
            `DELETE FROM agenda_excecoes WHERE member_id = ? AND data = ? AND tipo = 'bloqueado'
              AND (inicio IS NULL OR (inicio < ? AND fim > ?))`,
          ).bind(alvo, dataDoPedaco, t.fim, t.inicio).run();
        }
      } else {
        // Só neste dia: a exceção é que manda, e ela substitui o que havia na
        // mesma faixa — duas exceções contrárias sobre o mesmo horário é o que
        // deixava o dia indecifrável.
        await db().prepare(
          `DELETE FROM agenda_excecoes WHERE member_id = ? AND data = ? AND inicio IS NOT NULL
            AND inicio < ? AND fim > ?`,
        ).bind(alvo, dataDoPedaco, t.fim, t.inicio).run();
        await db().prepare("INSERT INTO agenda_excecoes (id,member_id,data,tipo,inicio,fim,criado_em) VALUES (?,?,?,?,?,?,?)")
          .bind(crypto.randomUUID(), alvo, dataDoPedaco, ligar ? "livre" : "bloqueado", t.inicio, t.fim, agora).run();
      }
      await anotar(antes, {
        alvo, membro: membro.name, ator: c.actor, ligar,
        inicio: t.inicio, fim: t.fim, data: dataDoPedaco, diaSemana, repetir, agora, faixaToda,
      });
    }
    return json({ ok: true, pedacos: pedacos.length });
  }

  // --- histórico ------------------------------------------------------
  if (acao === "historico.listar") {
    /* Quem vê o quê: o dono vê a mexida em qualquer agenda, e cada um vê a
       sua. É o mesmo recorte que vale para editar. */
    const ids = c.actor.isOwner
      ? c.state.members.filter((m) => m.active && funcaoDe(m) === "Closer").map((m) => m.id)
      : [c.actor.id];
    return json({ linhas: await listar([...new Set([...ids, c.actor.id])], 30) });
  }

  if (acao === "historico.desfazer") {
    const r = await desfazer(
      String(p.id ?? ""),
      (memberId) => memberId === c.actor.id || c.actor.isOwner,
      c.actor.name,
      agora,
    );
    if ("erro" in r) return json({ error: r.erro }, 409);
    return json(r);
  }

  if (acao === "dia.liberar") {
    // Tira tudo o que foi posto como exceção naquele dia: volta a valer só a
    // regra semanal.
    const data = soData(String(p.data ?? ""));
    if (!data) return json({ error: "Data inválida." }, 400);
    const r = await db().prepare("DELETE FROM agenda_excecoes WHERE member_id = ? AND data = ?").bind(alvo, data).run();
    return json({ ok: true, removidas: r.meta.changes ?? 0 });
  }

  return json({ error: "Ação desconhecida." }, 400);
}

const DIAS_LONGOS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/**
 * Anota a mudança no histórico — se ela mudou alguma coisa.
 *
 * O retrato de DEPOIS é relido do banco em vez de calculado aqui: a conta de
 * conjuntos e o `DELETE` das exceções bloqueadas ficam em dois lugares, e
 * histórico que diverge do banco é pior do que histórico nenhum. São duas
 * idas a mais ao D1 por gesto humano, que é raro por natureza.
 */
async function anotar(antes: Awaited<ReturnType<typeof retratar>>, i: {
  alvo: string; membro: string; ator: { id: string; name: string }; ligar: boolean;
  inicio: string; fim: string; data: string; diaSemana: number; repetir: boolean; agora: string;
  /* A faixa que a pessoa PEDIU, quando ela atravessa a meia-noite e por isso
     virou dois pedaços. Sem isto o histórico mostraria "22:00–24:00" e
     "00:00–03:00" como dois gestos sem relação, e quem lesse não saberia que
     desfazer um deixa a outra metade da madrugada de pé. */
  faixaToda?: string;
}) {
  const depois = await retratar(i.alvo, i.diaSemana, i.data);
  if (mesmoRetrato(antes, depois)) return;
  const alcance = i.repetir
    ? `${i.diaSemana === 0 || i.diaSemana === 6 ? "todo" : "toda"} ${DIAS_LONGOS[i.diaSemana]}`
    : `${i.data.slice(8)}/${i.data.slice(5, 7)}`;
  const pedaco = i.faixaToda ? ` (de ${i.faixaToda})` : "";
  await registrar({
    memberId: i.alvo, membroNome: i.membro, atorId: i.ator.id, atorNome: i.ator.name,
    acao: i.ligar ? "liberar" : "remover",
    resumo: `${i.ligar ? "Liberou" : "Removeu"} ${i.inicio}–${i.fim} · ${alcance}${pedaco}`,
    antes, agora: i.agora,
  });
}

