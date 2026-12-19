// Tira do CRM tudo o que é dado de demonstração e deixa só a operação real.
//
// O que ele NÃO encosta: venda da Cakto e da TMB, comprador, lead vindo de
// venda ou de DM, mensagem do Instagram, usuário, convite. Isso é o negócio.
//
// O que sai:
//  - o workspace `demo:<id>` inteiro (Mentoria Scale, Consultoria Growth,
//    Programa Essencial, Ana Costa, Lucas Martins e os leads de mentira);
//  - os testes A/B de exemplo;
//  - a trilha, as aulas, os scripts e o onboarding que o código semeia sozinho
//    na primeira abertura da operação.
//
// E, de quebra, renomeia a operação para "Mentoria AdsBorba" e grava a função
// de cada um na operação (Caio Closer, Kaio SDR) sem mexer no nível de acesso.
//
//   node scripts/limpar-exemplo.mjs             ensaio: conta e mostra
//   node scripts/limpar-exemplo.mjs --aplicar   grava
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const RAIZ = "C:/Users/Pichau/Trabalho/nexo-crm2";
const CONFIG = "dist/server/wrangler.deploy.json";
const APLICAR = process.argv.includes("--aplicar");

const DE = "Mentoria";
const PARA = "Mentoria AdsBorba";
const FUNCOES = { "closer.senior@exemplo.com": "Closer", "sdr.senior@exemplo.com": "SDR" };
// Um statement do D1 tem teto de tamanho: o documento vai em pedaços.
const PEDACO = 40_000;

function d1(sqlOuArquivo, { arquivo = false } = {}) {
  const args = ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "nexo-crm",
    "--remote", "--yes", "--json", "--config", CONFIG, arquivo ? "--file" : "--command", sqlOuArquivo];
  const saida = execFileSync(process.execPath, args, { cwd: RAIZ, encoding: "utf8", maxBuffer: 1 << 28 });
  const i = saida.indexOf("[");
  return i < 0 ? [] : JSON.parse(saida.slice(i)).flatMap((b) => b.results || []);
}
const aspas = (v) => `'${String(v).replace(/'/g, "''")}'`;

// ---------------------------------------------------------------------------
// 1. Ler o estado de hoje
// ---------------------------------------------------------------------------
const [{ data, revision }] = d1("SELECT data, revision FROM crm_workspaces WHERE id='main'");
const s = JSON.parse(data);
const demos = d1("SELECT id, length(data) tamanho FROM crm_workspaces WHERE id LIKE 'demo:%'");

const conta = {
  workspacesDemo: demos.length,
  leadsDemo: 0, contatosDemo: 0, vendasDemo: 0, tarefasDemo: 0, callsDemo: 0, operacoesDemo: new Set(),
  experimentos: s.experiments.length,
  trilhas: s.learning.tracks.length, aulas: s.learning.lessons.length,
  scripts: s.learning.scripts.length, onboarding: s.learning.onboarding.length,
};
for (const w of demos) {
  const d = JSON.parse(d1(`SELECT data FROM crm_workspaces WHERE id=${aspas(w.id)}`)[0].data);
  conta.leadsDemo += d.deals?.length || 0; conta.contatosDemo += d.contacts?.length || 0;
  conta.vendasDemo += d.sales?.length || 0; conta.tarefasDemo += d.tasks?.length || 0;
  conta.callsDemo += d.meetings?.length || 0;
  for (const p of d.projects || []) conta.operacoesDemo.add(p);
}

console.log("SAI (dado de demonstração):");
console.log(`  1. workspace de demonstração: ${conta.leadsDemo} leads, ${conta.contatosDemo} contatos, ${conta.vendasDemo} vendas, ${conta.tarefasDemo} tarefas, ${conta.callsDemo} calls`);
console.log(`     operações de mentira: ${[...conta.operacoesDemo].join(", ")}`);
console.log(`  2. testes A/B de exemplo: ${conta.experimentos}`);
console.log(`  3. treinamento semeado: ${conta.trilhas} trilhas, ${conta.aulas} aulas, ${conta.scripts} scripts, ${conta.onboarding} itens de onboarding`);
console.log(`  4. o modo "Demonstração" no topo e a faixa "dados de exemplo" (sai no código)`);
console.log(`  5. a operação "${DE}" vira "${PARA}" — nenhum dado é apagado nisso`);

console.log("\nFICA (dado real, conferido antes de apagar):");
console.log(`  leads ${s.deals.length} · contatos ${s.contacts.length} · vendas ${s.sales.length} · mensagens ${s.messages.length} · follow-ups ${s.followups.length} · funis ${s.funnels.length} · equipe ${s.members.length}`);

if (!APLICAR) { console.log("\nensaio: nada foi gravado. Rode com --aplicar."); process.exit(0); }

// ---------------------------------------------------------------------------
// 2. Mexer no documento
// ---------------------------------------------------------------------------
// Renomear a operação é trocar a string em todo lugar que a nomeia. Fazer isso
// no JSON cru pegaria também o nome de produto "Mentoria LTA"; por isso cada
// campo é tratado pelo nome.
const trocaLista = (arr) => { for (const x of arr || []) if (x && x.project === DE) x.project = PARA; };
s.projects = s.projects.map((p) => (p === DE ? PARA : p));
trocaLista(s.deals); trocaLista(s.contacts); trocaLista(s.funnels); trocaLista(s.followups);
trocaLista(s.experiments); trocaLista(s.teams); trocaLista(s.followupNotices);
trocaLista(s.learning.tracks); trocaLista(s.learning.lessons); trocaLista(s.learning.progress);
trocaLista(s.learning.scripts); trocaLista(s.learning.calls); trocaLista(s.learning.onboarding);
trocaLista(s.learning.onboarded); trocaLista(s.success.cases || []);
for (const m of s.members) m.projects = (m.projects || []).map((p) => (p === DE ? PARA : p));
for (const chave of ["projectDetails", "operationMaps", "followupDaily"]) {
  if (s[chave] && DE in s[chave]) { s[chave][PARA] = s[chave][DE]; delete s[chave][DE]; }
}
if (s.operationMaps[PARA]) s.operationMaps[PARA].project = PARA;
for (const i of Object.values(s.integrations || {})) if (i && i.project === DE) i.project = PARA;

// Fora o que é de demonstração.
s.experiments = [];
s.learning.tracks = []; s.learning.lessons = []; s.learning.scripts = [];
s.learning.onboarding = []; s.learning.progress = []; s.learning.onboarded = [];
// Marca a operação como já semeada: sem isto, `ensureLifecycle` recria tudo no
// próximo carregamento e a limpeza não dura um refresh.
s.learning.seeded = [...new Set([...(s.learning.seeded || []), PARA, DE])];

// Função na operação. O nível de acesso (`role`) fica exatamente como está.
for (const m of s.members) {
  const f = FUNCOES[(m.email || "").toLowerCase()];
  if (f) m.funcao = f;
}
s.settings.name = PARA;

// ---------------------------------------------------------------------------
// 3. Gravar
// ---------------------------------------------------------------------------
const tmp = `${process.env.TEMP}/nexo-limpeza`;
mkdirSync(tmp, { recursive: true });
const texto = JSON.stringify(s);
const pedacos = [];
for (let i = 0; i < texto.length; i += PEDACO) pedacos.push(texto.slice(i, i + PEDACO));

const arq = `${tmp}/limpeza.sql`;
writeFileSync(arq, [
  // Revisão sobe junto: o CRM usa revisão otimista e quem estiver com a tela
  // aberta tem de reler em vez de gravar por cima.
  `UPDATE crm_workspaces SET data = '', revision = ${Number(revision) + 1}, updated_at = ${aspas(new Date().toISOString())} WHERE id = 'main';`,
  ...pedacos.map((p) => `UPDATE crm_workspaces SET data = data || ${aspas(p)} WHERE id = 'main';`),
  ...demos.map((w) => `DELETE FROM crm_workspaces WHERE id = ${aspas(w.id)};`),
].join("\n"), "utf8");
d1(arq, { arquivo: true });

// ---------------------------------------------------------------------------
// 4. Conferir
// ---------------------------------------------------------------------------
const [depois] = d1("SELECT length(data) n FROM crm_workspaces WHERE id='main'");
const restantes = d1("SELECT COUNT(*) n FROM crm_workspaces WHERE id LIKE 'demo:%'")[0].n;
const leitura = JSON.parse(d1("SELECT data FROM crm_workspaces WHERE id='main'")[0].data);
console.log("\nconferindo:");
console.log(`  documento        ${[...texto].length} caracteres aqui · ${depois.n} lá`);
console.log(`  workspaces demo  ${restantes} restantes`);
console.log(`  operações        ${JSON.stringify(leitura.projects)}`);
console.log(`  leads/vendas     ${leitura.deals.length} / ${leitura.sales.length}`);
console.log(`  testes A/B       ${leitura.experiments.length}`);
console.log(`  trilhas/aulas    ${leitura.learning.tracks.length} / ${leitura.learning.lessons.length}`);
console.log(`  funções          ${leitura.members.map((m) => `${m.name}: ${m.role}${m.funcao ? ` · ${m.funcao}` : ""}`).join(" | ")}`);
const sobrou = leitura.deals.filter((d) => d.project !== PARA).length + leitura.contacts.filter((c) => c.project && c.project !== PARA).length;
console.log(sobrou ? `  ATENÇÃO: ${sobrou} registros fora de "${PARA}"` : `  tudo dentro de "${PARA}"`);
