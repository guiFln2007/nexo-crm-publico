/**
 * `formulario_respostas`: um envio de formulário por linha (ver lib/formularios.ts).
 *
 * A tabela nasce sozinha no primeiro uso, como a `aplicacao_envios`. Guarda
 * dado pessoal, então ela vai embora junto com o lead: `lead.apagar` chama
 * `apagarRespostasDoLead` (app/api/crm).
 */
import { db } from "./d1";
import type { RespostaGravada } from "./formularios";

let pronta = false;
async function garantir() {
  if (pronta) return;
  await db().batch([
    db().prepare(`CREATE TABLE IF NOT EXISTS formulario_respostas (
      id TEXT PRIMARY KEY, formulario TEXT NOT NULL, operacao TEXT NOT NULL, deal_id TEXT NOT NULL,
      nome TEXT NOT NULL, email TEXT, telefone TEXT, instagram TEXT, score INTEGER,
      respostas TEXT NOT NULL, utm TEXT NOT NULL, origem TEXT, em TEXT NOT NULL)`),
    db().prepare("CREATE INDEX IF NOT EXISTS formulario_respostas_deal ON formulario_respostas (deal_id)"),
    db().prepare("CREATE INDEX IF NOT EXISTS formulario_respostas_em ON formulario_respostas (em)"),
  ]);
  pronta = true;
}

export async function registrarResposta(r: Omit<RespostaGravada, "id" | "em"> & { em?: string }) {
  await garantir();
  await db().prepare(
    `INSERT INTO formulario_respostas (id, formulario, operacao, deal_id, nome, email, telefone, instagram, score, respostas, utm, origem, em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(), r.formulario, r.operacao, r.dealId, r.nome, r.email, r.telefone, r.instagram,
    r.score, JSON.stringify(r.respostas), JSON.stringify(r.utm), r.origem, r.em ?? new Date().toISOString(),
  ).run();
}

type Linha = {
  id: string; formulario: string; operacao: string; deal_id: string; nome: string; email: string | null;
  telefone: string | null; instagram: string | null; score: number | null; respostas: string; utm: string;
  origem: string | null; em: string;
};
const json = <T,>(t: string, padrao: T): T => { try { return JSON.parse(t) as T; } catch { return padrao; } };

/** As respostas mais recentes primeiro. O teto existe para a tela não crescer sem fim. */
export async function lerRespostas(limite = 2000): Promise<RespostaGravada[]> {
  await garantir();
  const { results } = await db().prepare("SELECT * FROM formulario_respostas ORDER BY em DESC LIMIT ?").bind(limite).all<Linha>();
  return (results ?? []).map((l) => ({
    id: l.id, formulario: l.formulario, operacao: l.operacao, dealId: l.deal_id, nome: l.nome,
    email: l.email, telefone: l.telefone, instagram: l.instagram, score: l.score,
    respostas: json<[string, string][]>(l.respostas, []), utm: json<Record<string, string>>(l.utm, {}),
    origem: l.origem, em: l.em,
  }));
}

export async function apagarRespostasDoLead(dealId: string) {
  await garantir();
  await db().prepare("DELETE FROM formulario_respostas WHERE deal_id = ?").bind(dealId).run();
}
