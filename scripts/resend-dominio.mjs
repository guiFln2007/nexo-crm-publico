// Prepara o domínio de envio no Resend e imprime os registros de DNS prontos
// para colar na Hostinger.
//
// Por que script e não "siga o painel": o valor do DKIM é gerado pelo Resend,
// é diferente a cada domínio e tem 400 caracteres — copiar da tela é onde o
// erro acontece. Aqui ele sai inteiro, com o nome do registro já no formato
// que a Hostinger espera (nome relativo, sem o domínio no fim).
//
//   node scripts/resend-dominio.mjs                   mostra o que já existe
//   node scripts/resend-dominio.mjs --criar           cria o domínio de envio
//   node scripts/resend-dominio.mjs --verificar       pede a verificação ao Resend
//
// A chave sai do .dev.vars (RESEND_API_KEY) e nunca é impressa.
import { readFileSync } from "node:fs";

const DOMINIO = process.env.RESEND_DOMINIO || "nexo.ratoads.com.br";
const RAIZ = "ratoads.com.br";

const vars = (() => {
  const out = {};
  for (const linha of readFileSync(new URL("../.dev.vars", import.meta.url), "utf8").split("\n")) {
    const l = linha.trim();
    if (!l || l.startsWith("#") || !l.includes("=")) continue;
    const i = l.indexOf("=");
    out[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
})();

const CHAVE = vars.RESEND_API_KEY;
if (!CHAVE) {
  console.error(`
A chave do Resend ainda não está no .dev.vars.

  1. Pegue a chave em https://resend.com/api-keys (permissão de envio basta)
  2. Abra o .dev.vars e troque a linha RESEND_API_KEY= pela chave
  3. Rode este script de novo

A chave fica só nesse arquivo, que está no .gitignore, e vai para o Worker por
stdin em scripts/subir-segredos.mjs -- não passa por linha de comando nem por log.
`);
  process.exit(1);
}

async function api(caminho, metodo = "GET", corpo) {
  const r = await fetch(`https://api.resend.com${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json" },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const texto = await r.text();
  let j;
  try { j = texto ? JSON.parse(texto) : {}; } catch { j = { raw: texto }; }
  if (!r.ok) throw new Error(`Resend ${r.status}: ${j.message || j.error || texto.slice(0, 200)}`);
  return j;
}

/** A Hostinger pede o nome RELATIVO ao domínio da zona, sem o domínio no fim. */
function nomeNaHostinger(nomeCompleto) {
  const limpo = String(nomeCompleto).replace(/\.$/, "");
  if (limpo === RAIZ) return "@";
  return limpo.endsWith(`.${RAIZ}`) ? limpo.slice(0, -(RAIZ.length + 1)) : limpo;
}

function mostrarRegistros(registros) {
  console.log(`\nRegistros para criar na Hostinger, na zona de DNS de ${RAIZ}:\n`);
  for (const reg of registros) {
    console.log(`  Tipo      ${reg.record}`);
    console.log(`  Nome      ${nomeNaHostinger(reg.name)}`);
    if (reg.priority !== undefined && reg.priority !== null) console.log(`  Prioridade ${reg.priority}`);
    console.log(`  TTL       3600 (ou o padrão da Hostinger)`);
    console.log(`  Valor     ${reg.value}`);
    console.log(`  Situação  ${reg.status}`);
    console.log("");
  }
  console.log(`Um TXT de DMARC não é exigido pelo Resend, mas melhora a entrega:
  Tipo TXT · Nome _dmarc.${nomeNaHostinger(DOMINIO)} · Valor  v=DMARC1; p=none; rua=mailto:${vars.RESEND_RELATORIO || "dono@exemplo.com"}
`);
}

const existentes = (await api("/domains")).data ?? [];
const achado = existentes.find((d) => d.name === DOMINIO);

if (process.argv.includes("--criar")) {
  if (achado) { console.log(`O domínio ${DOMINIO} já está cadastrado (${achado.status}).`); }
  else {
    // `region` manda em qual endereço de bounce o MX aponta. sa-east-1 é São
    // Paulo: menos salto para quem recebe no Brasil.
    const novo = await api("/domains", "POST", { name: DOMINIO, region: "sa-east-1" });
    console.log(`Domínio ${DOMINIO} criado no Resend (id ${novo.id}).`);
    mostrarRegistros(novo.records ?? []);
    process.exit(0);
  }
}

if (!achado) {
  console.log(`
O domínio ${DOMINIO} ainda não está no Resend.
Rode: node scripts/resend-dominio.mjs --criar
`);
  console.log(`Domínios já cadastrados: ${existentes.map((d) => `${d.name} (${d.status})`).join(", ") || "nenhum"}`);
  process.exit(0);
}

const detalhe = await api(`/domains/${achado.id}`);
console.log(`Domínio ${detalhe.name} · situação: ${detalhe.status} · região: ${detalhe.region}`);
mostrarRegistros(detalhe.records ?? []);

if (process.argv.includes("--verificar")) {
  await api(`/domains/${achado.id}/verify`, "POST");
  console.log("Verificação pedida. O Resend reconsulta o DNS; costuma levar alguns minutos.");
}

if (detalhe.status === "verified") {
  console.log(`Pronto para enviar. Ponha no .dev.vars e suba como segredo:
  RESEND_FROM=Nexo CRM <nexo@${DOMINIO}>
`);
}
