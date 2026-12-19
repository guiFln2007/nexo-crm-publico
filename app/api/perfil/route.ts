// O que cada pessoa pode mudar em si mesma: nome, telefone, foto e senha.
//
// É a única rota em que alguém escreve o próprio cadastro. Função e cargo
// ficam de fora de propósito — quem define papel é o dono, pela tela Equipe, e
// deixar a pessoa editar isso aqui seria deixá-la escolher o próprio acesso.
//
// A FOTO mora em tabela separada, e não no documento do CRM. O documento é
// lido inteiro a cada requisição: enfiar seis imagens em base64 lá dentro
// engordaria toda leitura do CRM para sempre — e foi carga de leitura que
// derrubou o banco em 20/11.
import { audit, hashPassword, passwordProblem, revokeAllSessions, userFromRequest, verifyPassword } from "@/lib/auth";
import { context, save, verifyOrigin } from "@/lib/server";
import { db } from "@/lib/d1";
import { mutateState } from "@/lib/commands";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "private, no-store" } });

const TABELA = `CREATE TABLE IF NOT EXISTS member_avatars (
  member_id TEXT PRIMARY KEY, data_url TEXT NOT NULL, updated_at TEXT NOT NULL)`;

/** Teto da foto já codificada. Acima disso, a tela redimensiona antes. */
const MAX_FOTO = 200 * 1024;

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  const id = new URL(request.url).searchParams.get("id") || user.id;
  try {
    await db().prepare(TABELA).run();
    const row = await db().prepare("SELECT data_url FROM member_avatars WHERE member_id = ?").bind(id)
      .first<{ data_url: string }>();
    return json({ foto: row?.data_url ?? null });
  } catch { return json({ foto: null }); }
}

export async function POST(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Faça login." }, 401);
  try { verifyOrigin(request); } catch { return json({ error: "Origem da solicitação inválida." }, 400); }

  let p: Record<string, unknown>;
  try { p = (await request.json()) as Record<string, unknown>; }
  catch { return json({ error: "Corpo não é JSON." }, 400); }

  // --- senha ---------------------------------------------------------------
  if (p.acao === "senha") {
    const atual = String(p.atual ?? "");
    const nova = String(p.nova ?? "");
    const problema = passwordProblem(nova);
    if (problema) return json({ error: problema }, 400);

    const linha = await db().prepare(
      "SELECT password_hash, password_salt, password_iterations FROM users WHERE id = ?",
    ).bind(user.id).first<{ password_hash: string; password_salt: string; password_iterations: number }>();
    if (!linha?.password_hash) return json({ error: "Sua conta ainda não tem senha definida." }, 400);

    const confere = await verifyPassword(atual, linha.password_hash, linha.password_salt, linha.password_iterations);
    // `verifyPassword` devolve um motivo quando a senha antiga foi criada com
    // um número de iterações que o Workers não alcança.
    if (confere === "incompativel") return json({ error: "Sua senha atual é antiga demais para conferir aqui. Use 'Esqueci minha senha'." }, 409);
    if (!confere) return json({ error: "A senha atual não confere." }, 400);
    if (nova === atual) return json({ error: "A senha nova é igual à atual." }, 400);

    const { hash, salt, iterations } = await hashPassword(nova);
    await db().prepare("UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ? WHERE id = ?")
      .bind(hash, salt, iterations, new Date().toISOString(), user.id).run();
    // Trocar senha derruba TODAS as sessões, inclusive a desta aba: é o
    // comportamento que já existe em definir-senha, e quem trocou a senha sabe
    // a nova. A tela avisa e manda para o login.
    await revokeAllSessions(user.id);
    await audit({ ...user }, "auth.senha_trocada");
    return json({ ok: true, senha: true });
  }

  // --- foto ----------------------------------------------------------------
  if (p.acao === "foto") {
    const foto = p.foto === null ? null : String(p.foto ?? "");
    if (foto !== null) {
      if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(foto)) {
        return json({ error: "Envie uma imagem PNG, JPEG ou WebP." }, 400);
      }
      if (foto.length > MAX_FOTO) return json({ error: "Imagem grande demais. Escolha uma menor." }, 400);
    }
    await db().prepare(TABELA).run();
    if (foto === null) await db().prepare("DELETE FROM member_avatars WHERE member_id = ?").bind(user.id).run();
    else {
      await db().prepare(
        `INSERT INTO member_avatars (member_id, data_url, updated_at) VALUES (?,?,?)
         ON CONFLICT(member_id) DO UPDATE SET data_url = excluded.data_url, updated_at = excluded.updated_at
         WHERE member_avatars.data_url IS NOT excluded.data_url`,
      ).bind(user.id, foto, new Date().toISOString()).run();
    }
    return json({ ok: true, foto });
  }

  // --- nome e telefone -----------------------------------------------------
  const c = await context(request);
  const novo = mutateState(c.state, { type: "perfil.save", payload: { name: p.nome, phone: p.telefone } }, c.actor, c.demo);
  const r = await save(c, novo);
  await audit(c.auth, "perfil.save", "members", c.actor.id);
  return json(r);
}
