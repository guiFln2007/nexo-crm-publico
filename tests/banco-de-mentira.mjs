// Um D1 de mentira, com só o que a fila de e-mail e os lembretes usam.
//
// Não é um SQLite: é uma tabela em memória que entende exatamente os comandos
// destes dois módulos. Um banco de verdade aqui esconderia o que se quer
// testar atrás de um motor de SQL — e o que se quer testar é a LÓGICA: que
// nada se perca e que nada saia duas vezes.
//
// Cada comando que o código manda está escrito aqui. Se alguém mudar o SQL do
// módulo sem passar por aqui, o teste falha em vez de passar por engano — que
// é o que se espera de um dublê.

export function bancoDeMentira() {
  const emails = [];
  const lembretes = [];
  const vistos = [];

  const agora = () => new Date().toISOString();

  const rodar = (sql, args) => {
    const s = sql.replace(/\s+/g, " ").trim();
    vistos.push(s);
    if (/^CREATE/i.test(s)) return { results: [], meta: { changes: 0 } };
    /* `ALTER TABLE ADD COLUMN` não muda nada aqui: a tabela de mentira é um
       objeto, e campo que não existe lê como `undefined`. */
    if (/^ALTER TABLE/i.test(s)) return { results: [], meta: { changes: 0 } };

    // ---------------- fila de e-mail ----------------
    /* A forma curta do insert: endereco de teste entra como `teste`, sem
       corpo e sem anexo, porque ele nunca vai ser entregue. */
    if (/^INSERT OR IGNORE INTO email_fila .*'teste'/i.test(s)) {
      const [id, chave, tipo, para, assunto, criado] = args;
      if (emails.some((l) => l.chave === chave)) return { results: [], meta: { changes: 0 } };
      emails.push({
        id, chave, tipo, para, assunto, html: "", texto: "",
        anexo_nome: null, anexo_tipo: null, anexo_conteudo: null,
        estado: "teste", tentativas: 0, erro: "endereco de teste: nao foi entregue de proposito",
        proxima_em: null, criado_em: criado, enviado_em: null,
      });
      return { results: [], meta: { changes: 1 } };
    }
    if (/^INSERT OR IGNORE INTO email_fila/i.test(s)) {
      const [id, chave, tipo, para, assunto, html, texto, an, at, ac, criado, proxima] = args;
      if (emails.some((l) => l.chave === chave)) return { results: [], meta: { changes: 0 } };
      emails.push({
        id, chave, tipo, para, assunto, html, texto,
        anexo_nome: an, anexo_tipo: at, anexo_conteudo: ac,
        estado: "pendente", tentativas: 0, erro: null,
        proxima_em: proxima, criado_em: criado, enviado_em: null,
      });
      return { results: [], meta: { changes: 1 } };
    }
    if (/^UPDATE email_fila SET estado = 'enviado'/i.test(s)) {
      const id = args[args.length - 1];
      const l = emails.find((x) => x.id === id);
      if (!l) return { results: [], meta: { changes: 0 } };
      // Duas formas do mesmo comando: a do envio imediato e a do cron.
      Object.assign(l, {
        estado: "enviado", enviado_em: args[0], proxima_em: null, erro: null,
        tentativas: args.length === 3 ? args[1] : 1,
      });
      return { results: [], meta: { changes: 1 } };
    }
    if (/^UPDATE email_fila SET estado = 'desistiu'/i.test(s)) {
      const [tent, erro, id] = args;
      const l = emails.find((x) => x.id === id);
      if (l) Object.assign(l, { estado: "desistiu", tentativas: tent, erro, proxima_em: null });
      return { results: [], meta: { changes: l ? 1 : 0 } };
    }
    if (/^UPDATE email_fila SET tentativas = 1,/i.test(s)) {
      const [erro, proxima, id] = args;
      const l = emails.find((x) => x.id === id);
      if (l) Object.assign(l, { tentativas: 1, erro, proxima_em: proxima });
      return { results: [], meta: { changes: l ? 1 : 0 } };
    }
    if (/^UPDATE email_fila SET tentativas = \?,/i.test(s)) {
      const [tent, erro, proxima, id] = args;
      const l = emails.find((x) => x.id === id);
      if (l) Object.assign(l, { tentativas: tent, erro, proxima_em: proxima });
      return { results: [], meta: { changes: l ? 1 : 0 } };
    }
    if (/^UPDATE email_fila SET estado = 'pendente'/i.test(s)) {
      let n = 0;
      for (const l of emails) {
        if (l.estado !== "desistiu") continue;
        Object.assign(l, { estado: "pendente", tentativas: 0, proxima_em: args[0] });
        n += 1;
      }
      return { results: [], meta: { changes: n } };
    }
    if (/FROM email_fila WHERE estado = 'pendente'/i.test(s)) {
      const [quando, limite] = args;
      const r = emails
        .filter((l) => l.estado === "pendente" && (!l.proxima_em || String(l.proxima_em) <= quando))
        .sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)))
        .slice(0, limite);
      return { results: r, meta: { changes: 0 } };
    }
    if (/SELECT estado, COUNT\(\*\)/i.test(s)) {
      const porEstado = new Map();
      for (const l of emails) {
        const atual = porEstado.get(l.estado) ?? { estado: l.estado, quantos: 0, ultimo: null, erro: null };
        atual.quantos += 1;
        if (l.enviado_em && (!atual.ultimo || l.enviado_em > atual.ultimo)) atual.ultimo = l.enviado_em;
        if (l.erro) atual.erro = l.erro;
        porEstado.set(l.estado, atual);
      }
      return { results: [...porEstado.values()], meta: { changes: 0 } };
    }
    if (/SELECT tipo, para, assunto, estado/i.test(s)) {
      return {
        results: [...emails].reverse().slice(0, 12).map((l) => ({
          tipo: l.tipo, para: l.para, assunto: l.assunto, estado: l.estado,
          erro: l.erro, quando: l.enviado_em ?? l.criado_em,
        })),
        meta: { changes: 0 },
      };
    }

    // ---------------- lembretes ----------------
    if (/^INSERT INTO agenda_lembretes/i.test(s)) {
      const [meeting_id, start, duracao, closer_email, closer_nome, lead_nome, sdr_nome, criado_em,
        lead_telefone, lead_instagram, deal_id, link] = args;
      const velho = lembretes.find((l) => l.meeting_id === meeting_id);
      if (!velho) {
        lembretes.push({ meeting_id, start, duracao, closer_email, closer_nome, lead_nome, sdr_nome,
          lead_telefone, lead_instagram, deal_id, link, enviado_em: null, criado_em });
      } else {
        // `ON CONFLICT`: a hora nova zera o aviso, a mesma hora o preserva.
        const mesmaHora = velho.start === start;
        Object.assign(velho, {
          start, duracao, closer_email, closer_nome, lead_nome, sdr_nome,
          lead_telefone, lead_instagram, deal_id, link,
          enviado_em: mesmaHora ? velho.enviado_em : null,
        });
      }
      return { results: [], meta: { changes: 1 } };
    }
    if (/^DELETE FROM agenda_lembretes WHERE meeting_id/i.test(s)) {
      const i = lembretes.findIndex((l) => l.meeting_id === args[0]);
      if (i >= 0) lembretes.splice(i, 1);
      return { results: [], meta: { changes: i >= 0 ? 1 : 0 } };
    }
    if (/^DELETE FROM agenda_lembretes WHERE start </i.test(s)) {
      const antes = lembretes.length;
      for (let i = lembretes.length - 1; i >= 0; i -= 1) if (lembretes[i].start < args[0]) lembretes.splice(i, 1);
      return { results: [], meta: { changes: antes - lembretes.length } };
    }
    /* O segundo passe, o dos 5 minutos: mesma tabela, outra coluna de
       controle. Fica antes do passe de 30 para o teste não casar o comando
       errado por semelhança. */
    if (/FROM agenda_lembretes WHERE aviso5_em IS NULL/i.test(s)) {
      const [de, ate, limite] = args;
      const r = lembretes
        .filter((l) => !l.aviso5_em && l.start > de && l.start <= ate)
        .sort((a, b) => a.start.localeCompare(b.start))
        .slice(0, limite);
      return { results: r, meta: { changes: 0 } };
    }
    if (/^UPDATE agenda_lembretes SET aviso5_em/i.test(s)) {
      const l = lembretes.find((x) => x.meeting_id === args[1]);
      if (l) l.aviso5_em = args[0] ?? agora();
      return { results: [], meta: { changes: l ? 1 : 0 } };
    }
    if (/FROM agenda_lembretes WHERE enviado_em IS NULL/i.test(s)) {
      const [de, ate, limite] = args;
      const r = lembretes
        .filter((l) => !l.enviado_em && l.start > de && l.start <= ate)
        .sort((a, b) => a.start.localeCompare(b.start))
        .slice(0, limite);
      return { results: r, meta: { changes: 0 } };
    }
    if (/^UPDATE agenda_lembretes SET enviado_em/i.test(s)) {
      const l = lembretes.find((x) => x.meeting_id === args[1]);
      if (l) l.enviado_em = args[0] ?? agora();
      return { results: [], meta: { changes: l ? 1 : 0 } };
    }

    throw new Error(`o banco de mentira nao conhece este comando: ${s.slice(0, 90)}`);
  };

  const prepare = (sql) => {
    let args = [];
    const stmt = {
      bind: (...a) => { args = a; return stmt; },
      run: async () => rodar(sql, args),
      all: async () => rodar(sql, args),
      first: async () => rodar(sql, args).results[0] ?? null,
      _rodar: () => rodar(sql, args),
    };
    return stmt;
  };

  return {
    emails, lembretes, vistos,
    limpar() { emails.length = 0; lembretes.length = 0; vistos.length = 0; },
    binding: {
      prepare,
      batch: async (cmds) => cmds.map((c) => c._rodar()),
    },
  };
}
