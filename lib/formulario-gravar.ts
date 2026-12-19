// A gravação de um formulário no documento do CRM, para as duas portas:
// `POST /api/formulario` (página externa, com token) e `POST /api/aplicacao`
// (a página pública do Projeto 0 aos 100k, servida pelo próprio CRM).
//
// Segue o padrão do documento: lê com a revisão, muta, grava conferindo a
// revisão, e tenta de novo se outra pessoa salvou no meio. O aviso sai DEPOIS,
// por quem chamou: aviso de lead que não entrou é pior do que lead sem aviso.
import { db } from "./d1";
import { upgradeState } from "./operations";
import { aplicarFormulario, type EntradaDeFormulario, type ExtrasDoFormulario, type FormularioGravado } from "./formulario";
import type { State } from "./crm";

type Linha = { owner_id: string; data: string; revision: number };

export type ResultadoDaGravacao =
  | { ok: true; gravado: FormularioGravado }
  | { ok: false; status: number; erro: string };

export async function gravarFormulario(d: EntradaDeFormulario, extras: ExtrasDoFormulario = {}): Promise<ResultadoDaGravacao> {
  /* Três voltas: a gravação só vale se a revisão não mudou, e quem perde a
     corrida relê e refaz. Mesmo laço do `automation.run`. */
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const linha = await db().prepare("SELECT owner_id, data, revision FROM crm_workspaces WHERE id = 'main'").first<Linha>();
    if (!linha) return { ok: false, status: 503, erro: "Workspace não encontrado." };

    let gravado: FormularioGravado;
    try {
      gravado = aplicarFormulario(upgradeState(JSON.parse(linha.data) as State, linha.owner_id), d, extras);
    } catch (e) {
      return { ok: false, status: 422, erro: (e as Error).message || "Não foi possível cadastrar o lead." };
    }

    const r = await db().prepare(
      "UPDATE crm_workspaces SET data = ?, revision = revision + 1, updated_at = ? WHERE id = 'main' AND revision = ?",
    ).bind(JSON.stringify(gravado.state), new Date().toISOString(), linha.revision).run();
    if (r.meta.changes === 1) return { ok: true, gravado };
  }
  return { ok: false, status: 409, erro: "O CRM está sendo salvo por outra pessoa. Tente de novo." };
}
