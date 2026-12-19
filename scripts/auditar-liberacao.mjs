// DRY RUN: quem comprou mentoria e em que estado está o acesso dele.
//
// NÃO ESCREVE NADA E NÃO ENVIA NADA. Só olha e conta.
//
// Existe por causa de duas janelas:
//
//   1. Entre 04/12/2026 14:18 BRT (quando o projeto `lta-membros` nasceu na
//      Vercel com um ADMIN_SECRET novo) e 05/12 ~17:05 BRT (quando o segredo
//      da mentoria foi acertado), TODA criação de usuário na LTA falhava com
//      401 — em silêncio, porque `createLtaUser` devolve `{ok:false}` e o
//      e-mail apenas sai sem o bloco da LTA.
//   2. Antes do deploy de 05/12 ~16:50 BRT não existia liberação automática:
//      quem comprou nesse período só tem acesso se alguém cadastrou na mão.
//
//   node scripts/auditar-liberacao.mjs
//   node scripts/auditar-liberacao.mjs --desde=2026-12-01T00:00:00Z
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const exigir = createRequire("C:/Users/Pichau/Trabalho/mentoria/package.json");
const { createClient } = exigir("@libsql/client");

const ENV = process.argv.find((a) => a.startsWith("--env="))?.slice(6)
  ?? "C:/Users/Pichau/AppData/Local/Temp/claude/C--Users-Pichau/37f44f73-8921-43de-9e7a-603eac94daeb/scratchpad";

/** Quando o ADMIN_SECRET da LTA passou a ser outro (projeto novo na Vercel). */
const QUEBROU_EM = "2026-12-04T17:18:17Z";
/** Quando o segredo da mentoria foi acertado e redeployado. */
const CONSERTADO_EM = "2026-12-05T20:05:00Z";
/** Quando a liberação automática entrou no ar. */
const AUTOMATICO_EM = "2026-12-05T19:52:00Z";

const DESDE = process.argv.find((a) => a.startsWith("--desde=")) ?.slice(8) ?? "2026-12-05T00:00:00Z";

const envDe = (arquivo, chave) => {
  for (const l of readFileSync(`${ENV}/${arquivo}`, "utf8").split(/\r?\n/)) {
    const m = l.match(new RegExp(`^${chave}="?(.*?)"?$`));
    if (m) return m[1];
  }
  return null;
};

const d1 = (sql) => JSON.parse(execFileSync(process.execPath,
  ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));

/** `gui***@gmail.com`. O relatório nunca mostra o endereço inteiro. */
const mascarar = (e) => {
  if (!e) return "(sem e-mail)";
  const [u, d] = e.split("@");
  return d ? `${u.slice(0, 3)}***@${d}` : "***";
};
const hora = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "-");

const mentoria = createClient({
  url: envDe("mentoria.env", "TURSO_DATABASE_URL"),
  authToken: envDe("mentoria.env", "TURSO_AUTH_TOKEN"),
});

async function listar(nome, base, segredo) {
  try {
    const r = await fetch(`${base}/api/admin/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: segredo }),
    });
    const cookie = r.headers.get("set-cookie")?.split(";")[0];
    if (!cookie) return { erro: `login HTTP ${r.status}` };
    const d = await (await fetch(`${base}/api/admin/users?limit=5000`, { headers: { Cookie: cookie } })).json();
    const arr = Array.isArray(d) ? d : (d.users ?? d.data ?? []);
    const por = new Map(arr.map((x) => [String(x.email ?? "").toLowerCase(), x]));
    return { por, total: arr.length };
  } catch (e) { return { erro: e.message }; }
}

// ---------------------------------------------------------------------------
console.log("AUDITORIA DA LIBERAÇÃO — DRY RUN, nada é escrito nem enviado");
console.log(`janela: desde ${hora(DESDE)} (BRT)`);
console.log(`  LTA quebrou em  ${hora(QUEBROU_EM)}`);
console.log(`  automático desde ${hora(AUTOMATICO_EM)}`);
console.log(`  LTA consertada em ${hora(CONSERTADO_EM)}`);
console.log("");

const vendas = d1(
  `SELECT s.order_id, s.platform, s.product_name, s.paid_at, s.gross_cents,
          b.email, b.name
     FROM sales s LEFT JOIN buyers b ON b.id = s.buyer_id
    WHERE s.line = 'MENTORIA' AND s.status = 'aprovada' AND s.archived_at IS NULL
      AND s.paid_at >= '${DESDE}'
    ORDER BY s.paid_at`,
)[0]?.results ?? [];

console.log(`vendas de mentoria aprovadas na janela: ${vendas.length}`);
if (!vendas.length) { mentoria.close(); process.exit(0); }

const rato = await listar("RatoAds", "https://ratoads.com.br", envDe("mentoria.env", "RATOADS_ADMIN_SECRET"));
console.log(`base da RatoAds: ${rato.erro ?? `${rato.total} usuários`}`);
console.log("");

const paraReenviar = [];
for (const v of vendas) {
  const email = String(v.email ?? "").trim().toLowerCase();
  const u = email
    ? await mentoria.execute({ sql: "SELECT id, username, created_at FROM m_users WHERE lower(email) = ?", args: [email] })
    : { rows: [] };
  const naMentoria = u.rows[0] ?? null;
  const naRato = email && rato.por ? rato.por.get(email) : null;

  const depoisDoAutomatico = String(v.paid_at) >= AUTOMATICO_EM;
  const naJanelaQuebrada = String(v.paid_at) >= QUEBROU_EM && String(v.paid_at) < CONSERTADO_EM;

  const falta = [];
  if (!naMentoria) falta.push("mentoria");
  if (rato.por && !naRato) falta.push("RatoAds");

  console.log(`${mascarar(email)} · ${v.product_name} · ${v.platform} · pago ${hora(v.paid_at)}`);
  console.log(`   mentoria: ${naMentoria ? `SIM (usuario ${naMentoria.username}, criado ${hora(naMentoria.created_at)})` : "NAO"}`);
  console.log(`   RatoAds:  ${rato.por ? (naRato ? "SIM" : "NAO") : "(nao consegui listar)"}`);
  /* "Recebeu e-mail" não tem registro próprio na mentoria: o e-mail sai no
     mesmo instante em que o aluno é criado. Então existir em `m_users` é a
     melhor evidência que há, e a ausência é certeza de que não recebeu. */
  console.log(`   e-mail:   ${naMentoria ? "saiu quando o aluno foi criado" : "NAO (nao houve criacao)"}`);
  console.log(`   contexto: ${depoisDoAutomatico ? "depois do automatico" : "ANTES do automatico (dependia de cadastro na mao)"}${naJanelaQuebrada ? " · dentro da janela em que a LTA recusava" : ""}`);
  if (falta.length) {
    console.log(`   >>> FALTA: ${falta.join(", ")}`);
    paraReenviar.push({ email, produto: v.product_name, falta });
  }
  console.log("");
}

console.log("RESUMO");
console.log(`  ${vendas.length} venda(s) de mentoria na janela`);
console.log(`  ${paraReenviar.length} comprador(es) com acesso faltando em alguma plataforma`);
for (const p of paraReenviar) console.log(`    ${mascarar(p.email)} — falta ${p.falta.join(", ")}`);
console.log("");
console.log("NADA FOI ENVIADO. Para liberar, o Gui aprova e aí sim roda a liberação.");
mentoria.close();
