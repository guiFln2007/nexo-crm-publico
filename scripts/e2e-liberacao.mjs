// Teste ao vivo da liberação de acesso, do "venda aprovada" ao e-mail.
//
// Registra uma venda de Mentoria no CRM PUBLICADO, como um closer faria, e
// mede quanto tempo passa até a área de membros ter criado o aluno e disparado
// os dois e-mails. É o único jeito de provar que o segredo compartilhado, o
// endereço da mentoria e a fila funcionam fora da máquina.
//
//   node scripts/e2e-liberacao.mjs
//   node scripts/e2e-liberacao.mjs --manter   (não apaga, para inspecionar)
//
// TUDO O QUE ELE CRIA SAI DEPOIS, num `finally`: a venda no CRM, a linha da
// fila, o aluno na mentoria e o usuário da RatoAds. As contas de
// auditoria são criadas e apagadas por `com-auditoria.mjs`, que já amarra
// isso. Conta de teste que sobrevive ao teste é acesso de verdade solto.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const exigir = createRequire("C:/Users/Pichau/Trabalho/mentoria/package.json");
const { createClient } = exigir("@libsql/client");

const BASE = "https://nexo-crm.nexoborba.workers.dev";
// O CRM recusa requisicao sem Origin igual ao host (protecao contra CSRF).
const CABECA = { "Content-Type": "application/json", Origin: BASE };
const MENTORIA = "https://mentoria.adsborbaplace.site";
const EMAIL = "dono+1@exemplo.com";
/* A prova de login usa um SEGUNDO endereço, e não o da venda simulada.
   Motivo: a senha só existe no instante em que é gerada (no banco ela é
   hash), e quem a recebe é quem CHAMA a liberação. Na venda simulada quem
   chama é o CRM, não este script — então o script faz a própria liberação,
   com `devolverCredenciais`, para ter o que digitar nas duas telas. */
const EMAIL_LOGIN = "dono+2@exemplo.com";
const NOME = "Teste Liberacao Automatica";
const PRODUTO = "Mentoria AdsBorba";
const VALOR_CENTS = 100; // R$ 1,00: é uma venda de mentira, e some no fim.
const MANTER = process.argv.includes("--manter");
const ENV = process.argv.find((a) => a.startsWith("--env="))?.slice(6)
  ?? "C:/Users/Pichau/AppData/Local/Temp/claude/C--Users-Pichau/37f44f73-8921-43de-9e7a-603eac94daeb/scratchpad";

const WRANGLER = "node_modules/wrangler/bin/wrangler.js";
const d1 = (sql) => execFileSync(process.execPath, [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const envDe = (arquivo, chave) => {
  for (const l of readFileSync(`${ENV}/${arquivo}`, "utf8").split(/\r?\n/)) {
    const m = l.match(new RegExp(`^${chave}="?(.*?)"?$`));
    if (m) return m[1];
  }
  return null;
};

/**
 * O segredo compartilhado com a mentoria, lido do `.dev.vars` (ignorado pelo
 * git). Não dá para pegar do Vercel: lá ele é do tipo Secret, e
 * `vercel env pull` devolve um marcador curto no lugar do valor.
 */
function segredoDaIntegracao() {
  for (const l of readFileSync(".dev.vars", "utf8").split(/\r?\n/)) {
    const m = l.match(/^MENTORIA_INTEGRACAO_SECRET=(.*)$/);
    if (m) return m[1].trim();
  }
  throw new Error("MENTORIA_INTEGRACAO_SECRET não está no .dev.vars");
}

const mentoria = createClient({
  url: envDe("mentoria.env", "TURSO_DATABASE_URL"),
  authToken: envDe("mentoria.env", "TURSO_AUTH_TOKEN"),
});

const agora = () => Date.now();
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const seg = (ms) => `${(ms / 1000).toFixed(1)}s`;

const linhas = [];
const log = (t) => { linhas.push(t); console.log(t); };

// ---------------------------------------------------------------------------
// Limpeza. Roda sempre, e cada pedaço falha sozinho.
// ---------------------------------------------------------------------------
async function limpar() {
  if (MANTER) { log("--manter: nada foi apagado."); return; }
  log("");
  log("LIMPEZA");
  for (const alvo of [EMAIL, EMAIL_LOGIN]) await limparUm(alvo);
}

/** Tira das quatro bases tudo que pertence a UM endereco de teste. */
async function limparUm(EMAIL) {
  log(`  -- ${EMAIL} --`);

  // 1. O aluno na mentoria (e a linha da liberação).
  try {
    const u = await mentoria.execute({ sql: "SELECT id FROM m_users WHERE email = ?", args: [EMAIL] });
    for (const r of u.rows) {
      const id = Number(r.id);
      for (const t of ["m_user_lessons", "m_daily_tasks", "m_achievements", "m_user_milestones", "m_user_stats", "m_user_goals", "m_next_steps", "m_offers", "m_calls", "m_agenda"]) {
        await mentoria.execute({ sql: `DELETE FROM ${t} WHERE user_id = ?`, args: [id] }).catch(() => {});
      }
      await mentoria.execute({ sql: "DELETE FROM m_users WHERE id = ?", args: [id] });
      log(`  mentoria: aluno ${id} apagado`);
    }
    if (!u.rows.length) log("  mentoria: nenhum aluno de teste encontrado");
  } catch (e) { log(`  ATENCAO mentoria (aluno): ${e.message}`); }
  try {
    const lib = await mentoria.execute({ sql: "DELETE FROM m_liberacoes WHERE email = ?", args: [EMAIL] });
    log(`  mentoria: ${lib.rowsAffected} linha(s) de m_liberacoes apagada(s)`);
  } catch (e) {
    // A tabela nasce no primeiro request depois do deploy: antes disso ela
    // simplesmente não existe, e isso não é falha de limpeza.
    log(`  mentoria: m_liberacoes ainda não existe (${String(e.message).slice(0, 60)})`);
  }

  /* A LTA saiu da liberação em 05/12/2026: a compra não cria mais usuário
     lá, então não há o que limpar. E o combinado é explícito: não apagar
     nada do que já existe na LTA. */

  // 3. A RatoAds.
  try {
    const segredo = envDe("mentoria.env", "RATOADS_ADMIN_SECRET");
    const login = await fetch("https://ratoads.com.br/api/admin/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: segredo }),
    });
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    if (!cookie) throw new Error(`login HTTP ${login.status}`);
    const lista = await (await fetch("https://ratoads.com.br/api/admin/users", { headers: { Cookie: cookie } })).json();
    const arr = Array.isArray(lista) ? lista : (lista.users ?? lista.data ?? []);
    const achado = arr.find((x) => (x.email ?? "").toLowerCase() === EMAIL);
    if (!achado) log("  RatoAds: nenhum usuario de teste encontrado");
    else {
      const d = await fetch(`https://ratoads.com.br/api/admin/users/${achado.id}`, { method: "DELETE", headers: { Cookie: cookie } });
      log(`  RatoAds: DELETE ${d.status} ${d.ok ? "apagado" : "FALHOU"}`);
    }
  } catch (e) { log(`  ATENCAO RatoAds: ${e.message}`); }

  /* 4. A venda, o comprador e a fila no CRM.
     Um comando por chamada, e NESTA ordem: `buyers` é alvo de chave
     estrangeira em `sales` e em `buyer_identities`, e o D1 cobra isso (o
     SQLite local não cobra). Apagar o comprador antes das identidades dele
     falha com FOREIGN KEY constraint. */
  const comandos = [
    ["linha da fila", `DELETE FROM liberacao_fila WHERE email = '${EMAIL}'`],
    ["venda", `DELETE FROM sales WHERE buyer_id IN (SELECT id FROM buyers WHERE email = '${EMAIL}')`],
    ["identidades do comprador", `DELETE FROM buyer_identities WHERE buyer_id IN (SELECT id FROM buyers WHERE email = '${EMAIL}')`],
    ["comprador", `DELETE FROM buyers WHERE email = '${EMAIL}'`],
  ];
  for (const [rotulo, sql] of comandos) {
    try {
      const saida = JSON.parse(d1(sql));
      log(`  CRM: ${rotulo} — ${saida[0]?.meta?.changes ?? 0} linha(s)`);
    } catch (e) { log(`  ATENCAO CRM (${rotulo}): ${String(e).slice(0, 160)}`); }
  }
}

// ---------------------------------------------------------------------------
// A prova de que a credencial gerada ENTRA nas três plataformas.
//
// Criar o aluno não é o mesmo que ele conseguir entrar: username trocado por
// e-mail, senha com caractere que o formulário recusa, conta criada mas
// inativa — tudo isso cria usuário e trava o login. Só o login prova.
//
// Nenhuma senha é impressa: o que sai daqui é "ENTROU" ou "RECUSOU".
// ---------------------------------------------------------------------------
async function provarLogins() {
  log("");
  log("LOGIN DE VERDADE NAS DUAS PLATAFORMAS");
  const resultados = {};

  // Liberação própria, só para ter as credenciais em mãos.
  const pedido = `teste-login:${Date.now()}`;
  const r = await fetch(`${MENTORIA}/api/integracao/venda-aprovada`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-nexo-integracao-secret": segredoDaIntegracao() },
    body: JSON.stringify({ pedidoId: pedido, email: EMAIL_LOGIN, nome: "Teste Login", origem: "e2e", devolverCredenciais: true }),
  });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok || !corpo.credenciais) {
    log(`  nao consegui as credenciais: HTTP ${r.status} status=${corpo.status ?? "-"} ${corpo.error ?? ""}`);
    return { erro: `HTTP ${r.status}` };
  }
  const { senha, ratoads: senhaRato } = corpo.credenciais;
  log(`  aluno de teste criado: usuario=${corpo.username} ratoads=${corpo.ratoads}`);

  // 1. Mentoria: o login é por USUÁRIO, não por e-mail. É o que o e-mail manda.
  try {
    const m = await fetch(`${MENTORIA}/api/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: corpo.username, password: senha }),
    });
    const temCookie = /token=/.test(m.headers.get("set-cookie") ?? "");
    resultados.mentoria = m.ok && temCookie ? "ENTROU" : `RECUSOU (HTTP ${m.status})`;
    log(`  mentoria (usuario ${corpo.username}): ${resultados.mentoria}`);
    // E o e-mail NÃO deve servir de usuário: se servisse, o e-mail estaria
    // mandando a coisa errada.
    const porEmail = await fetch(`${MENTORIA}/api/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: EMAIL_LOGIN, password: senha }),
    });
    log(`  mentoria (tentando com o e-mail no lugar do usuario): ${porEmail.ok ? "ENTROU" : `RECUSOU (HTTP ${porEmail.status})`}`);
  } catch (e) { resultados.mentoria = `ERRO ${e.message}`; log(`  mentoria: ${resultados.mentoria}`); }

  // 2. RatoAds.
  try {
    if (!senhaRato) { resultados.ratoads = "SEM SENHA (a criação falhou)"; }
    else {
      const a = await fetch("https://ratoads.com.br/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: EMAIL_LOGIN, password: senhaRato }),
      });
      resultados.ratoads = a.ok ? "ENTROU" : `RECUSOU (HTTP ${a.status})`;
    }
    log(`  RatoAds (e-mail + senha): ${resultados.ratoads}`);
  } catch (e) { resultados.ratoads = `ERRO ${e.message}`; log(`  RatoAds: ${resultados.ratoads}`); }

  return resultados;
}

// ---------------------------------------------------------------------------
// A jornada
// ---------------------------------------------------------------------------
async function jornada(vars) {
  // Entra como o DONO de auditoria: lançar venda na mão é dele ou de um
  // closer, e o dono não depende de estar marcado como closer no documento.
  const email = vars.AUDIT_DONO_EMAIL ?? "auditoria+dono@nexo.local";
  const senha = vars.AUDIT_DONO_SENHA;
  if (!senha) throw new Error(`AUDIT_DONO_SENHA não está no .dev.vars (achei: ${Object.keys(vars).filter((k) => k.startsWith("AUDIT")).join(", ") || "nenhuma"})`);

  const entrar = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: CABECA,
    body: JSON.stringify({ action: "login", email, password: senha }),
  });
  const cookie = entrar.headers.get("set-cookie")?.split(";")[0];
  if (!entrar.ok || !cookie) throw new Error(`login no CRM falhou: HTTP ${entrar.status} ${(await entrar.text()).slice(0, 160)}`);
  log("login no CRM como dono de auditoria: ok");

  // A venda manual exige um closer ativo; o de auditoria serve.
  const estado = await (await fetch(`${BASE}/api/crm`, { headers: { Cookie: cookie, Origin: BASE } })).json();
  const membros = estado?.state?.members ?? estado?.members ?? [];
  const eu = membros.find((m) => (m.email ?? "").toLowerCase() === "auditoria+closer@nexo.local")
    ?? membros.find((m) => (m.email ?? "").toLowerCase() === email);
  if (!eu) throw new Error(`não achei o closer de auditoria entre ${membros.length} membros`);

  // Garante que não sobrou nada de uma rodada anterior.
  await limpar();

  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  log("");
  log(`VENDA SIMULADA: ${PRODUTO} · ${EMAIL} · R$ ${(VALOR_CENTS / 100).toFixed(2)} · ${hoje}`);

  const t0 = agora();
  const venda = await fetch(`${BASE}/api/vendas/manual`, {
    method: "POST", headers: { ...CABECA, Cookie: cookie },
    body: JSON.stringify({
      nome: NOME, email: EMAIL, telefone: "", produto: PRODUTO, plataforma: "Pix",
      valorLiquidoCents: VALOR_CENTS, data: hoje, closerId: eu.id, confirmado: true,
    }),
  });
  const corpo = await venda.json().catch(() => ({}));
  const tVenda = agora() - t0;
  if (!venda.ok) throw new Error(`venda recusada: HTTP ${venda.status} ${JSON.stringify(corpo).slice(0, 220)}`);
  log(`  venda gravada no CRM em ${seg(tVenda)} (HTTP ${venda.status})`);

  // Espera a mentoria registrar a liberação.
  let liberacao = null;
  const limite = agora() + 120_000;
  while (agora() < limite) {
    const r = await mentoria.execute({ sql: "SELECT * FROM m_liberacoes WHERE email = ? ORDER BY id DESC LIMIT 1", args: [EMAIL] });
    if (r.rows.length) {
      liberacao = r.rows[0];
      if (liberacao.status === "liberado" || liberacao.status === "ja_tinha_acesso") break;
    }
    await esperar(1000);
  }
  const tLiberacao = agora() - t0;
  if (!liberacao) throw new Error(`a mentoria não registrou a liberação em ${seg(tLiberacao)}`);

  log(`  liberação registrada em ${seg(tLiberacao)}: status=${liberacao.status} origem=${liberacao.origem}`);
  log(`  passo a passo carimbado: ${liberacao.passo_a_passo_enviado_em ?? "NAO"}`);
  if (liberacao.erro) log(`  erro anotado: ${liberacao.erro}`);

  const aluno = await mentoria.execute({ sql: "SELECT id, username, name, created_at FROM m_users WHERE email = ?", args: [EMAIL] });
  log(`  aluno na mentoria: ${aluno.rows.length ? `id=${aluno.rows[0].id} usuario=${aluno.rows[0].username}` : "NAO CRIADO"}`);

  // O que a fila do CRM achou do resultado.
  try {
    const saida = JSON.parse(d1(`SELECT estado, tentativas, erro, passo_a_passo_em FROM liberacao_fila WHERE email = '${EMAIL}'`));
    const r = saida[0]?.results?.[0];
    if (r) log(`  fila do CRM: estado=${r.estado} tentativas=${r.tentativas} passo=${r.passo_a_passo_em ?? "-"} erro=${r.erro ?? "-"}`);
  } catch (e) { log(`  fila do CRM: nao consegui ler (${String(e).slice(0, 120)})`); }

  // Criar o aluno não é o mesmo que ele conseguir entrar. Prova as três telas
  // ANTES da limpeza, que é quando as credenciais ainda valem.
  const logins = await provarLogins();

  return { tVenda, tLiberacao, logins };
}

let resultado = null;
try {
  resultado = await comContasDeAuditoria(jornada);
} catch (e) {
  log(`FALHOU: ${e.message}`);
} finally {
  await limpar();
  log("");
  log(resultado
    ? `MEDIDO: venda no CRM ${seg(resultado.tVenda)} · acesso liberado na mentoria ${seg(resultado.tLiberacao)} depois da aprovação`
    : "MEDIDO: nada (a jornada falhou antes)");
  if (resultado?.logins) {
    log(`LOGIN: mentoria=${resultado.logins.mentoria ?? "-"} · RatoAds=${resultado.logins.ratoads ?? "-"}`);
  }
  try { mentoria.close(); } catch { /* já fechado */ }
}
