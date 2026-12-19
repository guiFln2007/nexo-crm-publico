// "Sua call começa em 30 minutos."
//
// O problema aqui não é mandar o e-mail: é SABER que existe uma call daqui a
// meia hora sem ler o documento do CRM. Ele tem meio megabyte, e isto roda de
// minuto em minuto; foi uma leitura assim, repetida, que derrubou o D1 em
// 20/11.
//
// Então a call deixa um bilhete numa tabela pequena no momento em que é
// marcada: hora de começo, para quem, com quem. O cron faz um SELECT indexado
// por hora e, no minuto normal, não volta linha nenhuma.
//
// O lembrete sai UMA vez por call: quem garante isso é a coluna `enviado_em`
// aqui e, por cima dela, a chave da fila de e-mail. Duas travas porque o cron
// de um minuto pode rodar duas vezes no mesmo minuto (uma rodada que demorou
// mais de 60 segundos), e lembrete repetido na caixa de entrada de quem vai
// atender é o tipo de coisa que faz a equipe desligar a notificação.
import { db } from "./d1";
import { enviar } from "./email";
import { avisarPessoa } from "./push";
import { corpoDoLembrete, type Lembrete } from "./email-lembrete";

export type { Lembrete };

export { corpoDoLembrete };


export const TABELA_LEMBRETES =
  `CREATE TABLE IF NOT EXISTS agenda_lembretes (
    meeting_id TEXT PRIMARY KEY,
    start TEXT NOT NULL,
    duracao INTEGER NOT NULL,
    closer_email TEXT NOT NULL,
    closer_nome TEXT NOT NULL,
    lead_nome TEXT NOT NULL,
    sdr_nome TEXT,
    enviado_em TEXT,
    criado_em TEXT NOT NULL,
    lead_telefone TEXT,
    lead_instagram TEXT,
    deal_id TEXT,
    link TEXT,
    sdr_email TEXT,
    aviso5_em TEXT)`;
export const INDICE_LEMBRETES =
  "CREATE INDEX IF NOT EXISTS agenda_lembretes_hora ON agenda_lembretes (enviado_em, start)";

let pronto = false;
async function garantir() {
  if (pronto) return;
  await db().batch([db().prepare(TABELA_LEMBRETES), db().prepare(INDICE_LEMBRETES)]);
  /* Colunas novas numa tabela que já existe em produção. `ALTER TABLE ADD
     COLUMN` que repete responde erro, e repetir é o caso normal: a partir da
     segunda vez a coluna está lá. */
  for (const coluna of ["lead_telefone TEXT", "lead_instagram TEXT", "deal_id TEXT", "link TEXT",
    "sdr_email TEXT", "aviso5_em TEXT"]) {
    try { await db().prepare(`ALTER TABLE agenda_lembretes ADD COLUMN ${coluna}`).run(); } catch { /* já existe */ }
  }
  pronto = true;
}

/**
 * Guarda (ou atualiza) o bilhete da call.
 *
 * Remarcar zera o `enviado_em`: a call mudou de hora, então o lembrete da
 * hora nova ainda não foi dado. Quando a hora NÃO muda, o `enviado_em` é
 * preservado — senão remarcar o closer de uma call que já teve lembrete
 * mandaria outro.
 */
export async function guardarLembrete(l: Lembrete) {
  await garantir();
  await db().prepare(
    `INSERT INTO agenda_lembretes (meeting_id, start, duracao, closer_email, closer_nome, lead_nome, sdr_nome, criado_em,
        lead_telefone, lead_instagram, deal_id, link, sdr_email)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(meeting_id) DO UPDATE SET
        start = excluded.start, duracao = excluded.duracao,
        closer_email = excluded.closer_email, closer_nome = excluded.closer_nome,
        lead_nome = excluded.lead_nome, sdr_nome = excluded.sdr_nome,
        lead_telefone = excluded.lead_telefone, lead_instagram = excluded.lead_instagram,
        deal_id = excluded.deal_id, link = excluded.link, sdr_email = excluded.sdr_email,
        aviso5_em = CASE WHEN agenda_lembretes.start = excluded.start THEN agenda_lembretes.aviso5_em ELSE NULL END,
        enviado_em = CASE WHEN agenda_lembretes.start = excluded.start THEN agenda_lembretes.enviado_em ELSE NULL END`,
  ).bind(l.meetingId, l.start, l.duracao, l.closerEmail, l.closerNome, l.leadNome, l.sdrNome, new Date().toISOString(),
    l.leadTelefone ?? null, l.leadInstagram ?? null, l.dealId ?? null, l.link ?? null,
    l.sdrEmail ?? null).run();
}

export async function esquecerLembrete(meetingId: string) {
  await garantir();
  await db().prepare("DELETE FROM agenda_lembretes WHERE meeting_id = ?").bind(meetingId).run();
}

type Linha = {
  meeting_id: string; start: string; duracao: number; closer_email: string;
  closer_nome: string; lead_nome: string; sdr_nome: string | null;
  lead_telefone: string | null; lead_instagram: string | null;
  deal_id: string | null; link: string | null; sdr_email: string | null;
};

/**
 * Manda o que vence nos próximos 30 minutos e ainda não foi avisado.
 *
 * A janela é "daqui até daqui a 30 min", e não "exatamente 30 min a partir de
 * agora": se o cron falhar por alguns minutos, a rodada seguinte ainda pega a
 * call — atrasado é melhor do que nada. Call que já começou não recebe aviso:
 * lembrete de uma call em andamento só assusta.
 */
export async function mandarLembretes(host: string, limite = 20) {
  await garantir();
  const agora = new Date();
  const limiteSuperior = new Date(agora.getTime() + 30 * 60_000).toISOString();
  const { results } = await db().prepare(
    `SELECT meeting_id, start, duracao, closer_email, closer_nome, lead_nome, sdr_nome,
            lead_telefone, lead_instagram, deal_id, link, sdr_email
       FROM agenda_lembretes
      WHERE enviado_em IS NULL AND start > ? AND start <= ?
      ORDER BY start LIMIT ?`,
  ).bind(agora.toISOString(), limiteSuperior, limite).all<Linha>();

  const devidos = results ?? [];
  let mandados = 0, pendentes = 0;
  for (const r of devidos) {
    const l: Lembrete = {
      meetingId: r.meeting_id, start: r.start, duracao: r.duracao,
      closerEmail: r.closer_email, closerNome: r.closer_nome,
      leadNome: r.lead_nome, sdrNome: r.sdr_nome,
      leadTelefone: r.lead_telefone, leadInstagram: r.lead_instagram,
      dealId: r.deal_id, link: r.link, sdrEmail: r.sdr_email,
    };
    const corpo = corpoDoLembrete(l, host);
    const saida = await enviar({
      // A hora entra na chave: remarcou, é outro lembrete.
      chave: `lembrete:${l.meetingId}:${l.start}`,
      tipo: "lembrete de call",
      para: l.closerEmail,
      assunto: corpo.assunto, html: corpo.html, texto: corpo.texto,
    });
    /* Marca como avisado em qualquer desfecho menos erro de programação: o
       que ficou pendente está na fila de e-mail, e é ela que reenvia. Repetir
       a varredura em cima da mesma call criaria uma linha nova a cada minuto. */
    if (saida.estado !== "sem-destinatario") {
      await db().prepare("UPDATE agenda_lembretes SET enviado_em = ? WHERE meeting_id = ?")
        .bind(new Date().toISOString(), r.meeting_id).run();
    }
    if (saida.estado === "enviado") mandados += 1;
    else if (saida.estado === "pendente") pendentes += 1;

    /* O aviso no aparelho vai junto, e vai também para QUEM MARCOU. O SDR é
       quem confirma com o lead quando o closer entra numa call e não sai; ele
       descobrir que a call era agora pelo "e aí, como foi?" é tarde. Aos 5
       minutos só o closer é avisado: aí a call é dele.
       Push nunca derruba o lembrete — ele é o reforço, o e-mail é o canal. */
    const quem = [l.closerEmail, ...(l.sdrEmail && l.sdrEmail !== l.closerEmail ? [l.sdrEmail] : [])];
    for (const email of quem) {
      try {
        await avisarPessoa(email, {
          titulo: email === l.closerEmail ? "Sua call começa em 30 minutos" : "Call que você marcou começa em 30 min",
          texto: `${l.leadNome} · ${corpo.assunto.split(", ").pop() ?? ""}${l.leadTelefone ? ` · ${l.leadTelefone}` : ""}`,
          url: l.dealId ? `/?lead=${encodeURIComponent(l.dealId)}` : "/#agenda",
          tag: `lembrete-${l.meetingId}`,
        });
      } catch { /* push é reforço */ }
    }
  }

  /* SEGUNDO PASSE: os 5 minutos, só no aparelho.
     E-mail a cinco minutos da call não chega a tempo de servir para nada, e
     duas mensagens na caixa de entrada pela mesma call fazem a pessoa parar
     de ler as duas. O que vale aqui é a tela e o celular. */
  const cinco = new Date(agora.getTime() + 5 * 60_000).toISOString();
  const { results: proximas } = await db().prepare(
    `SELECT meeting_id, start, duracao, closer_email, closer_nome, lead_nome, sdr_nome,
            lead_telefone, lead_instagram, deal_id, link, sdr_email
       FROM agenda_lembretes
      WHERE aviso5_em IS NULL AND start > ? AND start <= ?
      ORDER BY start LIMIT ?`,
  ).bind(agora.toISOString(), cinco, limite).all<Linha>();
  let avisados5 = 0;
  for (const r of proximas ?? []) {
    try {
      await avisarPessoa(r.closer_email, {
        titulo: "Sua call começa em 5 minutos",
        texto: `${r.lead_nome}${r.lead_telefone ? ` · ${r.lead_telefone}` : ""}`,
        url: r.deal_id ? `/?lead=${encodeURIComponent(r.deal_id)}` : "/#agenda",
        tag: `lembrete5-${r.meeting_id}`,
      });
      avisados5 += 1;
    } catch { /* push é reforço */ }
    await db().prepare("UPDATE agenda_lembretes SET aviso5_em = ? WHERE meeting_id = ?")
      .bind(new Date().toISOString(), r.meeting_id).run();
  }

  /* Limpeza: bilhete de call que já passou não serve mais. Uma vez por dia
     bastaria, mas apagar no mesmo passe evita mais um cron. O `LIMIT` da
     subconsulta mantém a escrita pequena. */
  let limpos = 0;
  if (agora.getUTCMinutes() === 7) {
    const r = await db().prepare(
      "DELETE FROM agenda_lembretes WHERE start < ?",
    ).bind(new Date(agora.getTime() - 2 * 86_400_000).toISOString()).run();
    limpos = r.meta.changes ?? 0;
  }
  return { devidos: devidos.length, mandados, pendentes, limpos, avisados5 };
}
