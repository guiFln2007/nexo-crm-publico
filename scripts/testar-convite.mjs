// Manda um convite de teste e diz exatamente por que falhou, quando falha.
//
// Existe porque as duas recusas que acontecem de verdade chegam como 403 e
// dizem coisas diferentes: "chave inválida" pede chave nova, e "domínio não
// verificado" pede DNS. Sem ler a mensagem, as duas parecem o mesmo erro.
//
// Enquanto o domínio não está verificado, o Resend só entrega para o e-mail
// do dono da conta — mandar para qualquer outro endereço é recusado. Então
// este script tenta o destino pedido e, se for esse o caso, diz o que falta.
//
//   node scripts/testar-convite.mjs cliente.teste@exemplo.com
import { readFileSync } from "node:fs";

const destino = (process.argv[2] || "cliente.teste@exemplo.com").trim().toLowerCase();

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

if (!vars.RESEND_API_KEY) {
  console.error("RESEND_API_KEY está vazia no .dev.vars. Cole a chave lá e rode de novo.");
  process.exit(1);
}

const remetente = vars.RESEND_FROM || "Nexo CRM <onboarding@resend.dev>";

// O mesmo corpo que o CRM manda. Importado do build para não existirem duas
// versões do e-mail — uma testada e outra enviada.
const { build } = await import("esbuild");
await build({
  entryPoints: ["lib/auth.ts"], bundle: true, platform: "node", format: "esm",
  outfile: ".sites-runtime/auth.mjs", alias: { "cloudflare:workers": "./tests/stub-workers.mjs" },
  logLevel: "warning",
});
const { corpoDoConvite } = await import("../.sites-runtime/auth.mjs");

const link = `${vars.APP_URL || "https://nexo-crm.nexoborba.workers.dev"}/definir-senha?token=teste-de-entrega`;
const { assunto, html, text } = corpoDoConvite(link, "invite");

console.log(`Enviando de ${remetente} para ${destino}...`);
const r = await fetch("https://api.resend.com/emails", {
  method: "POST",
  headers: { Authorization: `Bearer ${vars.RESEND_API_KEY}`, "Content-Type": "application/json" },
  body: JSON.stringify({ from: remetente, to: [destino], subject: `[teste] ${assunto}`, html, text }),
});

const corpo = await r.json().catch(() => ({}));

if (r.ok) {
  console.log(`\nEnviado. Id da mensagem: ${corpo.id}`);
  console.log("Confira a caixa de entrada (e o spam) de", destino);
  console.log("O histórico de entrega fica em https://resend.com/emails");
  process.exit(0);
}

console.error(`\nRecusado: ${r.status} ${corpo.message || corpo.name || ""}`);
const msg = String(corpo.message || "");
if (/domain is not verified|not verified/i.test(msg)) {
  console.error(`
O domínio do remetente ainda não está verificado. Caminho:
  1. node scripts/resend-dominio.mjs --criar
  2. crie os registros que ele imprimir na zona de DNS da Hostinger
  3. node scripts/resend-dominio.mjs --verificar
  4. ponha RESEND_FROM no .dev.vars e rode este teste de novo`);
} else if (/testing emails|own email address/i.test(msg)) {
  console.error(`
Sem domínio verificado, o Resend só entrega para o e-mail do dono da conta.
Para mandar para ${destino} é preciso verificar o domínio primeiro (veja
scripts/resend-dominio.mjs).`);
} else if (r.status === 401 || /API key/i.test(msg)) {
  console.error("\nA chave foi recusada. Gere outra em https://resend.com/api-keys e troque no .dev.vars.");
}
process.exit(1);
