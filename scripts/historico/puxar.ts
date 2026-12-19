// Puxa o histórico INTEIRO das duas plataformas e grava em JSON, para a
// conferência comparar com o banco sem chamar a API de novo.
//
// Roda na máquina (via esbuild + stub de `cloudflare:workers`), e não no
// Worker, de propósito: o `/token/` e o `/orders/` da Cakto são limitados por
// IP, e todo Worker da Cloudflare sai por um punhado de endereços
// compartilhados. Daqui o IP é o dele, e a conferência não disputa cota com a
// importação que está rodando em produção.
//
// Também não toca no D1: a comparação é feita depois, com uma consulta
// agregada só de leitura. O que derrubou o banco em 19 e 20/11 foi escrita e
// leitura em laço curto, e uma conferência de histórico não precisa de nenhuma
// das duas.
import * as cakto from "../../lib/integracoes/cakto";
import * as tmb from "../../lib/integracoes/tmb";
import type { NormalSale } from "../../lib/integracoes/tipos";
import { writeFileSync } from "node:fs";

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PAUSA_CAKTO = 1_200;

const saida = process.argv[2];
if (!saida) throw new Error("Informe o arquivo de saída.");

/** Um pedido só, mesmo que ele apareça em mais de um passe. */
const vistos = new Map<string, NormalSale>();
let paginas = 0;

function guardar(sales: NormalSale[]) {
  for (const s of sales) {
    if (!s.orderId) continue;
    const chave = `${s.platform}:${s.orderId}`;
    // O passe por status traz o pedido com o dado mais recente; o primeiro a
    // chegar já é o bom, e sobrescrever não muda nada. Mantém o primeiro para
    // a contagem ser estável entre execuções.
    if (!vistos.has(chave)) vistos.set(chave, s);
  }
}

async function passeCakto(nome: string, filtros: Record<string, string> = {}) {
  const antes = vistos.size;
  await cakto.eachOrderPage(async (sales, info) => {
    paginas++;
    guardar(sales);
    process.stderr.write(`cakto ${nome} pagina ${info.page} (+${sales.length}, total ${vistos.size}/${info.count})\n`);
    // Pausa entre páginas: o `/orders/` responde 429 quando se pede em
    // sequência, e aqui não há pressa nenhuma.
    await dormir(PAUSA_CAKTO);
  }, filtros);
  process.stderr.write(`cakto ${nome}: +${vistos.size - antes} novos\n`);
}

// Sem filtro de moeda a Cakto devolve só BRL, e `scheduled` não entra em
// listagem nenhuma sem ser pedido. São quatro passes para ver a conta inteira.
await passeCakto("brl");
await passeCakto("brl agendados", { status: "scheduled" });
await passeCakto("usd", { currency: "USD" });
await passeCakto("usd agendados", { currency: "USD", status: "scheduled" });

if (process.env.TMB_TOKEN) {
  await tmb.eachOrderPage(async (sales, info) => {
    paginas++;
    guardar(sales);
    process.stderr.write(`tmb pagina ${info.page} (+${sales.length}, total ${info.count})\n`);
  });
} else {
  process.stderr.write("TMB_TOKEN ausente: histórico da TMB não foi puxado\n");
}

const vendas = [...vistos.values()];
writeFileSync(saida, JSON.stringify({ puxadoEm: new Date().toISOString(), paginas, vendas }, null, 0));
process.stderr.write(`\n${vendas.length} pedidos em ${paginas} páginas -> ${saida}\n`);
