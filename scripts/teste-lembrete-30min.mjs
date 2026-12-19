// O lembrete de 30 minutos, do cron até a caixa de entrada.
//
// O que este teste prova, no CRM publicado: que o cron de um minuto encontra
// a call que começa em menos de meia hora, monta o aviso, põe na fila, entrega
// pelo Resend — e que o Resend diz `delivered`.
//
// O bilhete da call é PLANTADO direto em `agenda_lembretes`, com a hora e o
// destinatário do teste. O pedaço que falta cobrir aqui — a call marcada
// escrevendo esse bilhete — já é exercido em `tests/lembretes.test.ts` (nove
// casos, inclusive remarcar e cancelar) e no fluxo ponta a ponta, que marca
// três calls de verdade. O que só dá para ver no ar é daqui para frente.
//
// Marcar uma call de mentira na agenda de um closer de verdade para testar
// isso seria pior do que não testar: o aviso chegaria para ele.
//
// No fim, tudo o que o teste criou sai: o bilhete e a linha da fila.
//
//   node scripts/teste-lembrete-30min.mjs --para=dono@exemplo.com
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const PARA = arg("para", "dono@exemplo.com");
const MINUTOS = Number(arg("minutos", "28"));
const ID = `teste-lembrete-${Date.now()}`;

const vars = {};
for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(l.trim());
  if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const CHAVE = vars.RESEND_API_KEY;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const falhas = [];
const anota = (ok, texto) => { console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto); };

/** Uma consulta no D1 de produção. Devolve a primeira linha, ou null. */
function d1(sql) {
  /* O comando inteiro numa string, com aspas duplas por fora: passar o SQL
     como argumento solto com `shell: true` faz o shell quebrar a consulta nos
     espacos, e o wrangler reclama de "Unknown arguments". O SQL daqui so usa
     aspas simples, entao ele cabe inteiro dentro das duplas. */
  const limpo = sql.replace(/\s+/g, " ").trim();
  const saida = execSync(`npx wrangler d1 execute nexo-crm --remote --command "${limpo}" --json`,
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const bruto = saida.slice(saida.indexOf("["));
  try { return JSON.parse(bruto)?.[0]?.results ?? []; } catch { return []; }
}

const inicio = new Date(Date.now() + MINUTOS * 60_000).toISOString();
console.log(`call de teste as ${inicio.slice(11, 16)} UTC (daqui a ${MINUTOS} min) para ${PARA}`);

try {
  d1(`INSERT INTO agenda_lembretes (meeting_id, start, duracao, closer_email, closer_nome, lead_nome, sdr_nome, criado_em)
      VALUES ('${ID}', '${inicio}', 60, '${PARA}', 'Teste de entrega', 'Lead de exemplo (teste)', 'Nexo CRM', '${new Date().toISOString()}')`);
  const posto = d1(`SELECT meeting_id, start, enviado_em FROM agenda_lembretes WHERE meeting_id = '${ID}'`);
  anota(posto.length === 1, `bilhete plantado (${posto[0]?.start ?? "?"})`);

  /* Agora é esperar o cron. Ele roda de minuto em minuto na Cloudflare; a
     janela do lembrete é "daqui até daqui a 30 min", então a primeira rodada
     já pega. Dois minutos e meio de paciência cobrem a virada do minuto. */
  console.log("  …esperando o cron de um minuto (até 150s)");
  let enviado = null;
  for (let i = 0; i < 30; i += 1) {
    await dormir(5000);
    const linha = d1(`SELECT enviado_em FROM agenda_lembretes WHERE meeting_id = '${ID}'`);
    if (linha[0]?.enviado_em) { enviado = linha[0].enviado_em; break; }
  }
  anota(!!enviado, enviado ? `o cron marcou o lembrete como avisado (${enviado.slice(11, 19)} UTC)` : "o cron nao pegou o lembrete em 150s");

  const fila = d1(`SELECT estado, para, assunto, erro, resend_id FROM email_fila WHERE chave = 'lembrete:${ID}:${inicio}'`);
  anota(fila.length === 1, `a mensagem entrou na fila (${fila[0]?.assunto ?? "nao entrou"})`);
  anota(fila[0]?.estado === "enviado", `estado na fila: ${fila[0]?.estado ?? "?"}${fila[0]?.erro ? ` (${fila[0].erro})` : ""}`);
  anota(fila[0]?.para === PARA, `destinatario: ${fila[0]?.para ?? "?"}`);

  // E o Resend: aceitou ou entregou?
  if (fila[0]?.resend_id && CHAVE) {
    let estado = "?";
    for (let i = 0; i < 10; i += 1) {
      const r = await fetch(`https://api.resend.com/emails/${fila[0].resend_id}`, { headers: { Authorization: `Bearer ${CHAVE}` } });
      const j = await r.json().catch(() => ({}));
      estado = j.last_event || j.status || "?";
      if (estado !== "queued") break;
      await dormir(2500);
    }
    anota(estado === "delivered", `o Resend diz "${estado}" · id ${fila[0].resend_id}`);
  } else {
    anota(false, "a fila nao guardou o id do Resend");
  }
} finally {
  // Sai tudo, deu certo ou não.
  d1(`DELETE FROM agenda_lembretes WHERE meeting_id = '${ID}'; DELETE FROM email_fila WHERE chave LIKE 'lembrete:${ID}%'`);
  const sobrou = d1(`SELECT (SELECT COUNT(*) FROM agenda_lembretes WHERE meeting_id = '${ID}') AS bilhete,
                            (SELECT COUNT(*) FROM email_fila WHERE chave LIKE 'lembrete:${ID}%') AS fila`);
  console.log(`  limpeza: bilhete ${sobrou[0]?.bilhete ?? "?"} · fila ${sobrou[0]?.fila ?? "?"} (zero nos dois)`);
}

console.log("");
if (!falhas.length) console.log("o lembrete de 30 minutos sai pelo cron e chega.");
else { console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`); }
process.exitCode = falhas.length ? 1 : 0;
