/**
 * A base `Candidatos` (D1): uma linha por candidatura vinda de `/vagas`.
 *
 * Fica FORA do documento do CRM de propósito: candidato não é lead, não entra
 * no pipeline nem em métrica de venda. A tabela nasce sozinha no primeiro uso,
 * como a `formulario_respostas`.
 */
import { db } from "./d1";
import type { Candidatura, StatusDoCandidato, Vaga } from "./vagas";

export type Candidato = {
  id: string;
  vaga: Vaga;
  nome: string;
  whatsapp: string;
  email: string;
  cidade: string;
  perfil: string;
  respostas: [string, string][];
  utm: Record<string, string>;
  origem: string | null;
  status: StatusDoCandidato;
  observacoes: string;
  /** ISO. */
  em: string;
  atualizadoEm: string;
};

let pronta = false;
async function garantir() {
  if (pronta) return;
  await db().batch([
    db().prepare(`CREATE TABLE IF NOT EXISTS candidatos (
      id TEXT PRIMARY KEY, vaga TEXT NOT NULL, nome TEXT NOT NULL, whatsapp TEXT NOT NULL, email TEXT NOT NULL,
      cidade TEXT NOT NULL, perfil TEXT NOT NULL, respostas TEXT NOT NULL, utm TEXT NOT NULL, origem TEXT,
      status TEXT NOT NULL DEFAULT 'Novo', observacoes TEXT NOT NULL DEFAULT '', em TEXT NOT NULL, atualizado_em TEXT NOT NULL)`),
    db().prepare("CREATE INDEX IF NOT EXISTS candidatos_em ON candidatos (em)"),
  ]);
  pronta = true;
}

export async function registrarCandidato(c: Candidatura): Promise<string> {
  await garantir();
  const id = crypto.randomUUID(), agora = new Date().toISOString();
  await db().prepare(
    `INSERT INTO candidatos (id, vaga, nome, whatsapp, email, cidade, perfil, respostas, utm, origem, status, observacoes, em, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Novo', '', ?, ?)`,
  ).bind(id, c.vaga, c.nome, c.whatsapp, c.email, c.cidade, c.perfil, JSON.stringify(c.respostas), JSON.stringify(c.utm),
    c.utm.utm_source || null, agora, agora).run();
  return id;
}

type Linha = {
  id: string; vaga: Vaga; nome: string; whatsapp: string; email: string; cidade: string; perfil: string;
  respostas: string; utm: string; origem: string | null; status: StatusDoCandidato; observacoes: string; em: string; atualizado_em: string;
};
const ler = <T,>(t: string, padrao: T): T => { try { return JSON.parse(t) as T; } catch { return padrao; } };

export async function lerCandidatos(limite = 2000): Promise<Candidato[]> {
  await garantir();
  const { results } = await db().prepare("SELECT * FROM candidatos ORDER BY em DESC LIMIT ?").bind(limite).all<Linha>();
  return (results ?? []).map((l) => ({
    id: l.id, vaga: l.vaga, nome: l.nome, whatsapp: l.whatsapp, email: l.email, cidade: l.cidade, perfil: l.perfil,
    respostas: ler<[string, string][]>(l.respostas, []), utm: ler<Record<string, string>>(l.utm, {}), origem: l.origem,
    status: l.status, observacoes: l.observacoes, em: l.em, atualizadoEm: l.atualizado_em,
  }));
}

/** true = achou e gravou. */
export async function atualizarCandidato(id: string, campos: { status?: StatusDoCandidato; observacoes?: string }): Promise<boolean> {
  await garantir();
  const r = await db().prepare(
    "UPDATE candidatos SET status = COALESCE(?, status), observacoes = COALESCE(?, observacoes), atualizado_em = ? WHERE id = ?",
  ).bind(campos.status ?? null, campos.observacoes ?? null, new Date().toISOString(), id).run();
  return (r.meta?.changes ?? 0) > 0;
}

export async function apagarCandidato(id: string): Promise<boolean> {
  await garantir();
  const r = await db().prepare("DELETE FROM candidatos WHERE id = ?").bind(id).run();
  return (r.meta?.changes ?? 0) > 0;
}
