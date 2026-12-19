/**
 * /api/candidatos: a base Candidatos, na aba Aquisição > Formulários.
 *
 * Traz nome, telefone, e-mail e as respostas de quem se candidatou, então é
 * SÓ do dono e de quem tem papel de Administrador. O gate da tela (`forms`)
 * deixa o Gestor passar; esta rota o recusa por conta própria.
 *
 *   GET                       formulário + candidatos
 *   PATCH  {id, status?, observacoes?}
 *   DELETE ?id=               só para a limpeza dos testes no ar
 */
import { context, verifyOrigin } from "@/lib/server";
import { ehAdmin } from "@/lib/telas";
import { apagarCandidato, atualizarCandidato, lerCandidatos } from "@/lib/candidatos";
import {
  CRIADO_EM_DAS_VAGAS, LINK_DAS_VAGAS, NOME_DO_FORMULARIO_VAGAS, NOMES_DAS_VAGAS, STATUS_DO_CANDIDATO, type StatusDoCandidato,
} from "@/lib/vagas";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });
const NEGADO = "Só o dono e os Administradores veem os candidatos.";

async function admin(request: Request) {
  const { actor } = await context(request);
  if (!ehAdmin(actor)) throw new Error("SO_ADMIN");
}

function falha(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  if (msg === "AUTH_REQUIRED") return json({ error: "Faça login." }, 401);
  if (msg === "TELA_NEGADA" || msg === "SO_ADMIN") return json({ error: NEGADO }, 403);
  if (msg === "Origem da solicitação inválida.") return json({ error: msg }, 403);
  return json({ error: "Não foi possível carregar os candidatos." }, 500);
}

export async function GET(request: Request) {
  try {
    await admin(request);
    const candidatos = await lerCandidatos();
    return json({
      formulario: {
        nome: NOME_DO_FORMULARIO_VAGAS, link: LINK_DAS_VAGAS, criadoEm: CRIADO_EM_DAS_VAGAS, total: candidatos.length,
        porVaga: Object.fromEntries(Object.keys(NOMES_DAS_VAGAS).map((v) => [v, candidatos.filter((c) => c.vaga === v).length])),
      },
      vagas: NOMES_DAS_VAGAS,
      status: STATUS_DO_CANDIDATO,
      candidatos,
    });
  } catch (e) { return falha(e); }
}

export async function PATCH(request: Request) {
  try {
    verifyOrigin(request);
    await admin(request);
    const b = await request.json().catch(() => ({})) as { id?: unknown; status?: unknown; observacoes?: unknown };
    if (typeof b.id !== "string" || !b.id) return json({ error: "Candidato não informado." }, 400);
    const status = typeof b.status === "string" ? b.status : undefined;
    if (status !== undefined && !(STATUS_DO_CANDIDATO as readonly string[]).includes(status)) return json({ error: "Status inválido." }, 400);
    const observacoes = typeof b.observacoes === "string" ? b.observacoes.slice(0, 4000) : undefined;
    if (status === undefined && observacoes === undefined) return json({ error: "Nada para gravar." }, 400);
    const ok = await atualizarCandidato(b.id, { status: status as StatusDoCandidato | undefined, observacoes });
    return ok ? json({ ok: true }) : json({ error: "Candidato não encontrado." }, 404);
  } catch (e) { return falha(e); }
}

export async function DELETE(request: Request) {
  try {
    verifyOrigin(request);
    await admin(request);
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!id) return json({ error: "Candidato não informado." }, 400);
    return (await apagarCandidato(id)) ? json({ ok: true }) : json({ error: "Candidato não encontrado." }, 404);
  } catch (e) { return falha(e); }
}
