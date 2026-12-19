// Contas temporárias para auditar o layout entrando como cada função.
//
// Existem porque auditar tela de SDR e de closer pela conta do dono não serve:
// metade do que se quer ver são justamente as telas que o dono não enxerga do
// mesmo jeito. A senha é sorteada aqui e gravada só no .dev.vars — não passa
// por chat, por log nem por linha de comando.
//
//   node scripts/contas-auditoria.mjs --criar
//   node scripts/contas-auditoria.mjs --apagar
//
// `--local` faz tudo no SQLite de `.wrangler/state`, que e o banco do
// `npm start`. E o que a auditoria de layout usa enquanto esta consertando:
// cada rodada de correcao precisa de um CRM para entrar, e publicar em
// producao a cada tentativa seria mexer no que a equipe esta usando. A conta
// em producao fica para a conferencia final, depois de publicado.
//
// APAGAR NO FIM NÃO É OPCIONAL: são contas com acesso ao CRM de verdade.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { webcrypto as crypto } from "node:crypto";
import { join } from "node:path";

const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const CRIAR = process.argv.includes("--criar");
const APAGAR = process.argv.includes("--apagar");
const LOCAL = process.argv.includes("--local");

// O prefixo é a marca que permite apagar tudo depois sem tocar em conta real.
const PREFIXO = "auditoria+";
const CONTAS = [
  { chave: "AUDIT_SDR", email: `${PREFIXO}sdr@nexo.local`, nome: "Auditoria SDR", funcao: "SDR", role: "SDR" },
  { chave: "AUDIT_CLOSER", email: `${PREFIXO}closer@nexo.local`, nome: "Auditoria Closer", funcao: "Closer", role: "Closer" },
  /* O segundo SDR e o segundo closer existem para o teste de ponta a ponta
     poder provar o que ninguém vê: que a call marcada na agenda de um closer
     não aparece na do outro, e que o lead de um SDR não aparece para o
     colega. Isolamento só se demonstra com DUAS pessoas do mesmo papel. */
  { chave: "AUDIT_SDR2", email: `${PREFIXO}sdr2@nexo.local`, nome: "Auditoria SDR Dois", funcao: "SDR", role: "SDR" },
  { chave: "AUDIT_CLOSER2", email: `${PREFIXO}closer2@nexo.local`, nome: "Auditoria Closer Dois", funcao: "Closer", role: "Closer" },
  { chave: "AUDIT_GESTAO", email: `${PREFIXO}gestao@nexo.local`, nome: "Auditoria Gestão", funcao: "", role: "Gestor" },
  // Telas de dono (Integrações, Financeiro, Equipe, Administração) são
  // `soAdmin`: sem uma conta de Administrador não dá para auditá-las.
  /* `admin` NA TABELA `users` é o que faz alguém ser DONO do workspace — o
     papel "Administrador" no documento não basta. Sem isto a conta de
     auditoria do dono enxergava como um gestor qualquer, e o teste do que só
     o dono vê passava medindo a tela errada. */
  { chave: "AUDIT_DONO", email: `${PREFIXO}dono@nexo.local`, nome: "Auditoria Dono", funcao: "", role: "Administrador", papelNoBanco: "admin" },
];

function d1(sql, porArquivo = false) {
  // No remoto o banco e achado pelo NOME, direto na conta. No local quem vale
  // e o BINDING (`DB`): a config que o build gera chama o banco de
  // `site-creator-d1`, com id de enfeite, porque local nenhum id e usado — o
  // wrangler abre o SQLite de `.wrangler/state`, o mesmo par de opcoes do
  // `npm run start:worker`. Pedir "nexo-crm" ali devolve "Couldn't find a D1 DB",
  // e sem o `--persist-to` ele abre um banco vazio em outra pasta.
  const args = [WRANGLER, "d1", "execute", LOCAL ? "DB" : "nexo-crm", "--json"];
  if (LOCAL) args.push("--local", "--persist-to", join(".wrangler", "state"), "--config", join("dist", "server", "wrangler.json"));
  else args.push("--remote");
  if (porArquivo) {
    const arquivo = join(".sites-runtime", "auditoria.sql");
    writeFileSync(arquivo, sql, "utf8");
    args.push("--file", arquivo);
  } else args.push("--command", sql);
  const saida = execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return JSON.parse(saida.slice(saida.indexOf("[")))[0];
}

const aspas = (v) => `'${String(v).replace(/'/g, "''")}'`;

/** PBKDF2-SHA256, com o mesmo teto do Workers (ver lib/auth.ts). */
async function hashSenha(senha) {
  const iterations = 100_000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, 256);
  const b64 = (b) => Buffer.from(b).toString("base64");
  return { hash: b64(bits), salt: b64(salt), iterations };
}

const senhaForte = () => Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url") + "aA1!";

// --- apagar ---------------------------------------------------------------
if (APAGAR) {
  const { results } = d1(`SELECT id, email FROM users WHERE email LIKE '${PREFIXO}%'`);
  if (!results.length) console.log("Nenhuma conta de auditoria no banco.");
  else {
    const ids = results.map((r) => aspas(r.id)).join(",");
    // A agenda entra aqui: regra semanal e exceção de dia vivem em tabela
    // própria, e ficariam para trás se só os usuários fossem apagados.
    /* `push_subscriptions` nasce na primeira vez que alguém liga o aviso no
       celular (lib/push.ts a cria sob demanda), então no banco local ela
       simplesmente não existe — e um `DELETE` numa tabela ausente derruba o
       lote inteiro com SQLITE_ERROR, deixando as contas de auditoria para
       trás. Criar-se-a antes é mais barato do que ramificar: se já existe,
       não faz nada. */
    d1(`CREATE TABLE IF NOT EXISTS push_subscriptions (
          id TEXT PRIMARY KEY, user_id TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL, auth TEXT NOT NULL, user_agent TEXT,
          created_at TEXT NOT NULL, last_ok_at TEXT, failures INTEGER NOT NULL DEFAULT 0);
        DELETE FROM sessions WHERE user_id IN (${ids}); DELETE FROM invites WHERE user_id IN (${ids});
        DELETE FROM login_attempts WHERE email LIKE '${PREFIXO}%';
        DELETE FROM agenda_regras WHERE member_id IN (${ids}); DELETE FROM agenda_excecoes WHERE member_id IN (${ids});
        DELETE FROM agenda_historico WHERE member_id IN (${ids}) OR ator_id IN (${ids});
        DELETE FROM push_subscriptions WHERE user_id IN (${ids});
        DELETE FROM audit_log WHERE user_id IN (${ids});
        DELETE FROM users WHERE id IN (${ids});`, true);

    /* A fila de e-mail e os lembretes das calls de teste, em chamada SEPARADA.
       Sem isto eles ficam para trás: são linhas PENDENTES, e no dia em que a
       chave do Resend entrar a fila despeja dezenas de avisos de call de
       mentira em endereços que não existem — bounce em série é o jeito mais
       rápido de queimar a reputação de um domínio de envio.

       SEPARADA porque as duas tabelas nascem sob demanda (`garantir()`) e no
       SQLite local simplesmente NÃO EXISTEM: dentro do lote acima, um
       "no such table: email_fila" derrubava a transação inteira e as contas de
       auditoria — contas com acesso ao CRM de verdade — ficavam de pé. Em
       produção as duas existem e isto roda igual. */
    for (const sql of [
      `DELETE FROM email_fila WHERE para LIKE '${PREFIXO}%'`,
      `DELETE FROM agenda_lembretes WHERE closer_email LIKE '${PREFIXO}%' OR meeting_id IN (
         SELECT meeting_id FROM agenda_lembretes WHERE closer_nome LIKE 'Auditoria %')`,
    ]) {
      try { d1(sql, true); }
      catch (e) {
        const texto = String(e?.stdout || e?.message || e);
        if (!/no such table/i.test(texto)) throw e;
        console.log(`  (${/FROM (\w+)/.exec(sql)?.[1]} não existe neste banco; nada a apagar)`);
      }
    }
    console.log(`${results.length} conta(s) apagadas: ${results.map((r) => r.email).join(", ")}`);
  }

  /* A venda de teste.
     O teste de ponta a ponta registra uma venda de verdade pelo "Adicionar
     venda" — é o único jeito de provar que ela chega em Leads, Vendas, Visão
     geral e Desempenho. Ela entra na tabela `sales`, com um comprador em
     `buyers`, e não sairia junto com o documento: por isso é apagada aqui,
     pelo mesmo prefixo `auditoria+` do e-mail. `installments` vem no caminho
     porque a venda manual pode gerar parcela, e parcela órfã apareceria no
     financeiro sem nenhuma venda para explicar. */
  const compradores = d1(`SELECT id, name FROM buyers WHERE email LIKE '${PREFIXO}%'`).results;
  if (compradores.length) {
    const bids = compradores.map((b) => aspas(b.id)).join(",");
    const vendas = d1(`SELECT id FROM sales WHERE buyer_id IN (${bids})`).results;
    if (vendas.length) {
      const sids = vendas.map((v) => aspas(v.id)).join(",");
      d1(`DELETE FROM installments WHERE sale_id IN (${sids}); DELETE FROM sales WHERE id IN (${sids});`, true);
    }
    d1(`DELETE FROM buyer_identities WHERE buyer_id IN (${bids}); DELETE FROM buyers WHERE id IN (${bids});`, true);
    console.log(`${vendas.length} venda(s) de teste e ${compradores.length} comprador(es) de teste apagados.`);
  } else console.log("Nenhuma venda de teste no banco.");

  // Os membros saem do documento do CRM junto — e com eles tudo o que a
  // auditoria criou: lead de teste, a call marcada nele, o contato e as
  // janelas de disponibilidade. Auditoria que deixa rastro no pipeline da
  // equipe não terminou.
  const linha = d1("SELECT data, revision FROM crm_workspaces WHERE id = 'main'").results[0];
  const estado = JSON.parse(linha.data);
  /* Pelo e-mail E pelo NOME. Pessoa de auditoria criada para testar o fluxo de
     "dar acesso" nasce SEM e-mail (é justamente o que falta nela), e pelo
     filtro antigo ficava para trás no documento depois do teste. */
  const idsAuditoria = new Set(estado.members
    .filter((m) => String(m.email || "").startsWith(PREFIXO) || /^Auditoria /.test(String(m.name || "")))
    .map((m) => m.id));

  const contagem = { membros: 0, leads: 0, contatos: 0, calls: 0, janelas: 0, tarefas: 0, mensagens: 0,
    relatos: 0, followups: 0, avisos: 0, historico: 0, vendasDoc: 0, devolucoes: 0, lixeira: 0 };

  const nomeDeTeste = (id) => /^Lead da auditoria/i.test(estado.contacts.find((x) => x.id === id)?.name ?? "");
  const idsLeads = new Set(estado.deals.filter((d) => nomeDeTeste(d.contactId)).map((d) => d.id));

  /* Remoção por ÍNDICE, e não reescrevendo o array.
     `deals` sozinho tem 130 KB, e um `json_set` com o array inteiro é recusado
     com SQLITE_TOOBIG. `json_remove` com os índices cabe em algumas centenas
     de bytes — e vai em ordem DECRESCENTE, porque o SQLite aplica um caminho
     de cada vez e cada remoção desloca os índices seguintes. */
  const remover = (campo, condicao) => {
    const lista = estado[campo] ?? [];
    const indices = lista.map((item, i) => (condicao(item) ? i : -1)).filter((i) => i >= 0);
    if (!indices.length) return 0;
    for (let k = 0; k < indices.length; k += 40) {
      const lote = indices.slice(k, k + 40).sort((a, b) => b - a);
      d1(`UPDATE crm_workspaces SET data = json_remove(data, ${lote.map((i) => `'$.${campo}[${i}]'`).join(", ")}) WHERE id = 'main';`);
    }
    return indices.length;
  };

  contagem.calls = remover("meetings", (m) => idsLeads.has(m.dealId));
  contagem.tarefas = remover("tasks", (t) => idsLeads.has(t.dealId));
  contagem.mensagens = remover("messages", (m) => idsLeads.has(m.dealId));
  contagem.janelas = remover("disponibilidade", (j) => idsAuditoria.has(j.memberId));
  /* O rastro do "como foi a call": WIN, LOSS e FUP escrevem em `feedback` (o
     relato), em `followups` (a retomada marcada), em `followupNotices` (o
     aviso "pra falar hoje") e em `audit` (o histórico do card, que é o que o
     Desempenho conta). Sem estes cinco, apagar o lead deixava o número do
     closer de teste de pé no painel e um follow-up fantasma na fila de
     alguém. */
  contagem.relatos = remover("feedback", (f) => idsLeads.has(f.dealId) || idsAuditoria.has(f.actorId));
  contagem.followups = remover("followups", (f) => idsLeads.has(f.dealId));
  contagem.avisos = remover("followupNotices", (n) => idsAuditoria.has(n.ownerId)
    || (n.leadIds ?? []).some((id) => idsLeads.has(id)));
  /* `state.audit` guarda o ator pelo NOME, não por id (`Activity` é
     `{at, actor, text}`), então o filtro aqui é pelo nome das contas. O
     histórico de cada card não entra nesta conta: ele mora dentro do próprio
     `deal.history` e sai junto com o lead. */
  const nomesAuditoria = new Set(estado.members.filter((m) => idsAuditoria.has(m.id)).map((m) => m.name));
  contagem.historico = remover("audit", (a) => nomesAuditoria.has(a.actor));
  contagem.vendasDoc = remover("sales", (v) => idsLeads.has(v.dealId));
  contagem.devolucoes = remover("devolucoes", (x) => idsLeads.has(x.dealId));
  contagem.leads = remover("deals", (d) => idsLeads.has(d.id));
  contagem.contatos = remover("contacts", (c) => /^Lead da auditoria/i.test(c.name ?? ""));
  contagem.membros = remover("members", (m) => idsAuditoria.has(m.id));
  /* A lixeira é cópia do card: lead de teste mandado para lá no meio do teste
     voltaria a aparecer em qualquer restauração. */
  contagem.lixeira = remover("lixeira", (d) => idsLeads.has(d.id) || nomeDeTeste(d.contactId));

  const fim = d1(`UPDATE crm_workspaces SET revision = revision + 1, updated_at = ${aspas(new Date().toISOString())} WHERE id = 'main' AND revision = ${linha.revision};`);
  if (fim.meta.changes !== 1) console.log("AVISO: o documento mudou durante a limpeza; confira o resultado.");
  console.log(`Removidos do documento: ${contagem.membros} membro(s), ${contagem.leads} lead(s) de teste, ${contagem.contatos} contato(s), ${contagem.calls} call(s), ${contagem.janelas} janela(s), ${contagem.tarefas} tarefa(s), ${contagem.relatos} relato(s), ${contagem.followups} follow-up(s), ${contagem.avisos} aviso(s), ${contagem.historico} linha(s) de historico, ${contagem.vendasDoc} venda(s) no documento, ${contagem.lixeira} na lixeira.`);

  // E as linhas do .dev.vars.
  const caminho = new URL("../.dev.vars", import.meta.url);
  const texto = readFileSync(caminho, "utf8");
  const limpo = texto.split("\n").filter((l) => !/^AUDIT_/.test(l.trim()) && !/contas de auditoria/i.test(l)).join("\n");
  writeFileSync(caminho, limpo, "utf8");
  console.log("Senhas removidas do .dev.vars. Auditoria encerrada.");
  process.exit(0);
}

if (!CRIAR) {
  console.log("Use --criar ou --apagar.");
  process.exit(2);
}

// --- criar ----------------------------------------------------------------
const linha = d1("SELECT owner_id, data, revision FROM crm_workspaces WHERE id = 'main'").results[0];
const estado = JSON.parse(linha.data);
const operacao = estado.projects[0];
const agora = new Date().toISOString();
const comandos = [];
const segredos = [];

for (const c of CONTAS) {
  const existente = d1(`SELECT id FROM users WHERE email = ${aspas(c.email)}`).results[0];
  const id = existente?.id ?? crypto.randomUUID();
  const senha = senhaForte();
  const { hash, salt, iterations } = await hashSenha(senha);

  comandos.push(
    `INSERT INTO users (id,email,name,role,password_hash,password_salt,password_iterations,active,created_at,updated_at)
     VALUES (${aspas(id)},${aspas(c.email)},${aspas(c.nome)},${aspas(c.papelNoBanco ?? "member")},${aspas(hash)},${aspas(salt)},${iterations},1,${aspas(agora)},${aspas(agora)})
     ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash, password_salt=excluded.password_salt,
       password_iterations=excluded.password_iterations, role=excluded.role, active=1, updated_at=excluded.updated_at;`,
  );
  segredos.push(`${c.chave}_EMAIL=${c.email}`, `${c.chave}_SENHA=${senha}`);

  const jaMembro = estado.members.find((m) => m.email === c.email);
  const membro = {
    id, name: c.nome, email: c.email, role: c.role, funcao: c.funcao,
    active: true, allLeads: false, finance: false, export: false, projects: [operacao],
  };
  if (jaMembro) Object.assign(jaMembro, membro);
  else estado.members.push(membro);
}

d1(comandos.join("\n"), true);
d1(`UPDATE crm_workspaces SET data = json_set(data, '$.members', json(${aspas(JSON.stringify(estado.members))})), revision = revision + 1, updated_at = ${aspas(agora)} WHERE id = 'main' AND revision = ${linha.revision};`, true);

appendFileSync(new URL("../.dev.vars", import.meta.url),
  `\n# --- contas de auditoria (temporárias; apagar com --apagar) ---\n${segredos.join("\n")}\n`, "utf8");

console.log(`${CONTAS.length} conta(s) de auditoria prontas, na operação "${operacao}" (${LOCAL ? "banco local" : "PRODUÇÃO"}).`);
console.log("As senhas foram gravadas no .dev.vars (AUDIT_*). Não foram impressas aqui.");
console.log("\nAo terminar: node scripts/contas-auditoria.mjs --apagar");
