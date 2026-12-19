// A comissão de cada um, no aviso de venda.
//
// Até 30/11 toda venda mandava o MESMO aviso para todos os aparelhos
// (`avisarTodos`): "Venda nova · R$ 4.304,28". Agora cada pessoa recebe o
// número dela, calculado aqui no servidor — e **só o dela**. O aparelho não
// decide nada: ele recebe um texto já pronto e cifrado para ele, então não
// existe o caminho em que o SDR lê a fatia do closer.
//
// ## De onde sai o número
//
// Da MESMA função que a tela de Desempenho usa, `repartirVenda` em
// `lib/comissao.ts`. Isso não é economia de código: é a única forma de o aviso
// no bolso e o painel nunca discordarem. Conversa sobre comissão com alguém
// que trabalhou não sobrevive a dois números diferentes.
//
// ## Por que o aviso sai DUAS vezes
//
// A venda nasce sem card. O pipeline é manual desde 20/11: a venda da Cakto ou
// da TMB só é amarrada a um lead quando o closer marca WIN na mão
// (`lib/integracoes/pipeline.ts`), e isso pode acontecer antes ou depois de o
// dinheiro cair. Enquanto não há card não há SDR nem closer, e a regra reparte
// entre o dono e os sêniores — que é exatamente o que o Desempenho mostra.
//
// Então o aviso roda nos dois momentos:
//
//   1. quando a venda ENTRA, com quem dá para saber naquele instante;
//   2. quando ela é VINCULADA a um card, e aí o SDR e o closer daquele card
//      passam a ter fatia.
//
// A tabela `sale_commissions` guarda o que já foi avisado a quem, e o segundo
// disparo só fala com quem ENTROU ou com quem MUDOU de valor. Sem ela, o dono
// receberia o mesmo aviso duas vezes por venda.
import { db } from "./d1";
import { avisarPessoa, pushConfigurado } from "./push";
import { avisosDaVenda, type VendaAvisada } from "./comissao-texto";
import type { State } from "./crm";

const TABELA = `CREATE TABLE IF NOT EXISTS sale_commissions (
  sale_id TEXT NOT NULL,
  email TEXT NOT NULL,
  nome TEXT NOT NULL,
  papel TEXT NOT NULL,
  centavos INTEGER NOT NULL,
  avisado_em TEXT NOT NULL,
  PRIMARY KEY (sale_id, email))`;

export async function garantirTabelaComissoes() {
  await db().prepare(TABELA).run();
}

export { textoDaComissao, SEM_FATIA, avisosDaVenda } from "./comissao-texto";
export type { VendaAvisada, AvisoDaPessoa } from "./comissao-texto";

/**
 * Manda o que mudou e guarda o que mandou.
 *
 * Devolve quantos avisos saíram. Nunca lança: push quebrado não pode derrubar
 * a importação de uma venda.
 */
export async function avisarComissoes(state: State, venda: VendaAvisada): Promise<{ enviados: number; pessoas: number }> {
  if (!pushConfigurado()) return { enviados: 0, pessoas: 0 };
  await garantirTabelaComissoes();

  const avisos = avisosDaVenda(state, venda);
  if (!avisos.length) return { enviados: 0, pessoas: 0 };

  /* O que já foi avisado desta venda. Quem já recebeu o MESMO valor fica de
     fora: o segundo disparo (quando o card é vinculado) tem de falar só com
     quem entrou na repartição ou com quem mudou de fatia. */
  const { results } = await db().prepare(
    "SELECT email, centavos FROM sale_commissions WHERE sale_id = ?",
  ).bind(venda.saleId).all<{ email: string; centavos: number }>();
  const jaAvisado = new Map(results.map((r) => [r.email, Number(r.centavos)]));

  const agora = new Date().toISOString();
  let enviados = 0, pessoas = 0;

  for (const a of avisos) {
    if (jaAvisado.get(a.email) === a.centavos) continue;
    pessoas += 1;
    try {
      const r = await avisarPessoa(a.email, {
        titulo: a.titulo, texto: a.texto, url: "/", tag: `nexo-venda-${venda.saleId}`,
      });
      enviados += r.enviados;
    } catch { /* um aparelho fora do ar não impede os outros */ }
    /* Grava mesmo quando nenhum aparelho recebeu: a linha é o registro de
       QUANTO esta pessoa leva nesta venda, e é dela que a tela do CRM tira o
       texto do toast. Aparelho é só um dos caminhos. */
    try {
      await db().prepare(
        `INSERT INTO sale_commissions (sale_id,email,nome,papel,centavos,avisado_em)
         VALUES (?,?,?,?,?,?)
         ON CONFLICT(sale_id,email) DO UPDATE SET
           nome=excluded.nome, papel=excluded.papel,
           centavos=excluded.centavos, avisado_em=excluded.avisado_em
         WHERE sale_commissions.centavos IS NOT excluded.centavos`,
      ).bind(venda.saleId, a.email, a.nome, a.papel, a.centavos, agora).run();
    } catch { /* idem */ }
  }

  return { enviados, pessoas };
}

/** O documento do CRM, cru. Só é lido quando uma venda merece aviso. */
export async function lerEstado(): Promise<State | null> {
  const linha = await db().prepare(
    "SELECT data FROM crm_workspaces WHERE id = 'main'",
  ).first<{ data: string }>();
  if (!linha?.data) return null;
  try { return JSON.parse(linha.data) as State; } catch { return null; }
}
