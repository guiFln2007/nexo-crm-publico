// O que entra no CRM.
//
// Este é o CRM da MENTORIA. Venda de low ticket (LTA, LTG, RatoAds) não é
// trabalho do comercial: ela chegava, avisava no celular de todo mundo e
// somava no dashboard junto com o que a equipe fechou — em 20/11/2026 eram
// R$ X mil do mês que ninguém da operação tinha vendido.
//
// A regra, desde então:
//
// - **Mentoria entra sempre.** As ofertas da TMB e a Mentoria da Cakto.
// - **O resto só entra como DOWNSELL**: quando quem comprou já era um lead do
//   pipeline, por e-mail ou telefone. Aí a venda é do comercial, e é o único
//   caso em que low ticket interessa aqui.
// - **Ou registrada na mão**, pelo "Adicionar venda" do closer.
//
// O que não passa não é gravado, não avisa e não soma. O que já estava fica
// com `archived_at` — exclusão suave, reversível por script.
import { db } from "../d1";
import type { Line } from "./tipos";

/** A linha que entra sem perguntar nada. */
export const LINHA_MENTORIA: Line = "MENTORIA";
export const ehMentoria = (line: Line) => line === LINHA_MENTORIA;

export type ChavesDeLead = { emails: Set<string>; fones: Set<string> };

export const soDigitos = (v: string | null | undefined) => String(v || "").replace(/\D/g, "");
/** Dez dígitos finais: é o que sobrevive a DDI, zero à esquerda e nono dígito. */
const chaveDeFone = (v: string | null | undefined) => {
  const f = soDigitos(v);
  return f.length >= 10 ? f.slice(-10) : "";
};

/* O documento do CRM tem meio megabyte, e a sondagem roda a cada minuto. Ler
   uma vez por rodada e guardar por um minuto é a diferença entre uma leitura e
   uma por venda importada. */
const VALIDADE = 60_000;
let cache: { em: number; chaves: ChavesDeLead } | null = null;

export function esquecerLeads() { cache = null; }

/**
 * E-mails e telefones de quem tem card VIVO no pipeline.
 *
 * Card na lixeira não conta: os 116 que a importação criou sozinha foram para
 * lá em 20/11, e contá-los faria toda venda de low ticket parecer downsell —
 * exatamente o que a regra veio impedir.
 */
export async function chavesDosLeads(agora = Date.now()): Promise<ChavesDeLead> {
  if (cache && agora - cache.em < VALIDADE) return cache.chaves;
  const chaves: ChavesDeLead = { emails: new Set(), fones: new Set() };
  try {
    const row = await db().prepare("SELECT data FROM crm_workspaces WHERE id = 'main'").first<{ data: string }>();
    if (row) {
      const doc = JSON.parse(row.data) as {
        deals?: { contactId: string; deletedAt?: string }[];
        contacts?: { id: string; email?: string; phone?: string }[];
      };
      const vivos = new Set((doc.deals ?? []).filter((d) => !d.deletedAt).map((d) => d.contactId));
      for (const c of doc.contacts ?? []) {
        if (!vivos.has(c.id)) continue;
        if (c.email) chaves.emails.add(c.email.toLowerCase().trim());
        const f = chaveDeFone(c.phone);
        if (f) chaves.fones.add(f);
      }
    }
  } catch { /* sem documento legível, nenhuma venda de low ticket passa */ }
  cache = { em: agora, chaves };
  return chaves;
}

/** O comprador desta venda já é um lead do pipeline? */
export function ehDownsell(buyer: { email?: string | null; phone?: string | null }, chaves: ChavesDeLead): boolean {
  const email = (buyer.email || "").toLowerCase().trim();
  if (email && chaves.emails.has(email)) return true;
  const fone = chaveDeFone(buyer.phone);
  return !!fone && chaves.fones.has(fone);
}

/**
 * Esta venda entra no CRM?
 *
 * `jaGravada` existe para a venda que já passou pela porta continuar sendo
 * atualizada: downsell importado ontem que vira reembolso hoje tem de chegar,
 * senão o faturamento fica mentindo para sempre.
 */
export async function entraNoCrm(
  line: Line,
  buyer: { email?: string | null; phone?: string | null },
  jaGravada: boolean,
): Promise<boolean> {
  if (ehMentoria(line) || jaGravada) return true;
  return ehDownsell(buyer, await chavesDosLeads());
}
