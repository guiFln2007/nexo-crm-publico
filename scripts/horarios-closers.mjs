// Cadastra janela de atendimento de closer no D1, pelo mesmo comando da tela.
//
// Por que não um INSERT no banco: a agenda não é tabela, é parte do documento
// versionado do CRM (`state.disponibilidade`). Escrever lá à mão pularia as
// regras que a tela aplica — operação válida, pessoa ativa, HH:MM, fim depois
// do início, janela que não encosta na outra — e pularia a revisão otimista,
// que é o que impede atropelar quem estiver editando na mesma hora.
//
// Então o script faz o que o navegador faz: lê o documento, roda
// `mutateState('disponibilidade.save')` para cada janela e grava uma vez,
// conferindo a revisão.
//
//   node scripts/horarios-closers.mjs           ensaio: mostra o que faria
//   node scripts/horarios-closers.mjs --gravar  executa
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const GRAVAR = process.argv.includes("--gravar");
const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");

// Provisório, para o pipeline poder ser testado hoje. Cada closer edita o
// próprio horário pela Agenda depois — o que este script grava não é especial.
const CLOSERS = ["Closer Sênior", "Acácio", "Matheus", "Felipe"];
const DIAS = [1, 2, 3, 4, 5];                       // segunda a sexta
const JANELAS = [["09:00", "12:00"], ["14:00", "19:00"]];

function d1(sql) {
  const saida = execFileSync(
    process.execPath,
    [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--command", sql],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
}

// `lib/commands.ts` é TypeScript e importa meio projeto: o jeito de usar a
// função de verdade, em vez de reimplementá-la, é empacotar como os testes
// fazem. `cloudflare:workers` não existe aqui e entra como stub.
await build({
  entryPoints: ["lib/commands.ts"],
  bundle: true, platform: "node", format: "esm",
  outfile: ".sites-runtime/commands.mjs",
  alias: { "cloudflare:workers": "./tests/stub-workers.mjs" },
  logLevel: "warning",
});
const { mutateState } = await import("../.sites-runtime/commands.mjs");

const linha = d1("SELECT owner_id, data, revision FROM crm_workspaces WHERE id = 'main'")[0];
if (!linha) throw new Error("workspace 'main' não existe no D1.");
let estado = JSON.parse(linha.data);
const revisao = Number(linha.revision);

const dono = estado.members.find((m) => m.id === linha.owner_id);
if (!dono) throw new Error("dono do workspace não está na lista de membros.");
// A gestão pode cadastrar horário de outra pessoa; o comando exige isso.
const ator = {
  isOwner: true, id: dono.id, name: dono.name, role: dono.role,
  projects: estado.projects, allLeads: true, finance: true, export: true,
};

const NOME_DIA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
let criadas = 0, jaTinha = 0;

for (const nome of CLOSERS) {
  const membro = estado.members.find((m) => m.active && m.name === nome);
  if (!membro) { console.log(`  FALTA    ${nome} não está na equipe (ou está inativo)`); continue; }

  for (const dia of DIAS) {
    for (const [inicio, fim] of JANELAS) {
      // Idempotência: rodar duas vezes não pode falhar no "encosta em outra".
      const existe = (estado.disponibilidade || []).some(
        (j) => j.memberId === membro.id && j.dia === dia && j.inicio === inicio && j.fim === fim,
      );
      if (existe) { jaTinha++; continue; }
      estado = mutateState(
        estado,
        { type: "disponibilidade.save", payload: { memberId: membro.id, project: membro.projects?.[0] ?? estado.projects[0], dia, inicio, fim } },
        ator,
      );
      criadas++;
    }
  }
  const minhas = (estado.disponibilidade || []).filter((j) => j.memberId === membro.id);
  const resumo = DIAS.map((d) => NOME_DIA[d]).join(", ");
  console.log(`  ${nome.padEnd(12)} ${minhas.length} janelas  ${resumo}  ${JANELAS.map((j) => j.join("–")).join(" e ")}`);
}

console.log(`\n${criadas} janela(s) a criar, ${jaTinha} já estavam lá. Fuso do workspace: ${estado.settings?.timezone}.`);

if (!criadas) { console.log("Nada a gravar."); process.exit(0); }
if (!GRAVAR) { console.log("\nEnsaio. Para gravar: node scripts/horarios-closers.mjs --gravar"); process.exit(0); }

// Grava só o campo que mudou, com `json_set`, e não o documento inteiro.
//
// Não é otimização: o documento tem meio megabyte, e meio megabyte dentro de
// um statement é recusado de duas formas diferentes — em `--command` o
// Windows responde ENAMETOOLONG, e por arquivo o próprio SQLite responde
// `statement too long: SQLITE_TOOBIG`. O array de janelas tem alguns
// quilobytes e passa.
//
// A segurança disso é conferida antes: o comando só pode ter tocado nos dois
// campos que vão ser gravados. `audit` é um deles porque o comando registra
// "disponibilidade.save" no log, como faz pela tela. Se ele mexeu em mais
// alguma coisa — uma migração de documento pendente, por exemplo —, o script
// para em vez de gravar um pedaço e perder o resto.
const CAMPOS = ["disponibilidade", "audit"];
const semOsCampos = (s) => JSON.stringify({ ...s, ...Object.fromEntries(CAMPOS.map((c) => [c, null])) });
if (semOsCampos(JSON.parse(linha.data)) !== semOsCampos(estado)) {
  throw new Error(
    "o comando mexeu em mais do que a agenda e o log (provavelmente uma migração de documento pendente). "
    + "Abra o CRM na tela, salve qualquer coisa para o documento subir de versão, e rode de novo.",
  );
}

const agora = new Date().toISOString();
const aspas = (v) => `'${String(v).replace(/'/g, "''")}'`;
const campo = (nome) => `'$.${nome}', json(${aspas(JSON.stringify(estado[nome]))})`;
const sql = `UPDATE crm_workspaces
   SET data = json_set(data, ${CAMPOS.map(campo).join(", ")}),
       revision = revision + 1, updated_at = ${aspas(agora)}
 WHERE id = 'main' AND revision = ${revisao}`;

// Mesmo reduzido aos dois campos, o statement passa de 50 KB (o log de
// auditoria é a maior parte) e não cabe na linha de comando do Windows. Vai
// por arquivo: para UPDATE serve, porque o `--file` devolve o `meta.changes`,
// que é o que a revisão otimista precisa conferir.
const arquivo = join(".sites-runtime", "horarios.sql");
writeFileSync(arquivo, `${sql};`, "utf8");
const saida = execFileSync(
  process.execPath,
  [WRANGLER, "d1", "execute", "nexo-crm", "--remote", "--json", "--file", arquivo],
  { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
);
const meta = JSON.parse(saida.slice(saida.indexOf("[")))[0].meta;
if (meta.changes !== 1) throw new Error("o documento mudou durante a rodada; nada foi gravado. Rode de novo.");
console.log(`\nGravado. Revisão ${revisao} -> ${revisao + 1}.`);
