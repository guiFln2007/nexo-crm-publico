// Tela Equipe: só admin. Ver os 3, reenviar convite, desativar/reativar acesso.
import { env } from "cloudflare:workers";
import { audit, createInvite, criarUsuario, ensureUsers, normalizeEmail, revokeAllSessions, sendInviteEmail, userFromRequest } from "@/lib/auth";
import { context, save } from "@/lib/server";
import { mutateState } from "@/lib/commands";
import { funcaoDe, type Role } from "@/lib/crm";
import { abrirAgendaSeVazia } from "@/lib/agenda-padrao";
import { db } from "@/lib/d1";
import { enderecoPublico } from "@/lib/endereco";

export const dynamic = "force-dynamic";

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

function verifyOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) throw new Error("Origem da solicitação inválida.");
}

async function requireAdmin(request: Request) {
  const user = await userFromRequest(request);
  if (!user) throw new Error("AUTH_REQUIRED");
  if (user.role !== "admin") throw new Error("Só o administrador acessa a equipe.");
  return user;
}

export async function GET(request: Request) {
  try {
    await ensureUsers();
    await requireAdmin(request);
    const { results } = await db().prepare(
      `SELECT u.id, u.email, u.name, u.role, u.active, u.last_login_at,
              (u.password_hash IS NOT NULL) AS tem_senha,
              (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > ?) AS sessoes,
              (SELECT MAX(i.expires_at) FROM invites i WHERE i.user_id = u.id AND i.used_at IS NULL AND i.expires_at > ?) AS convite_expira
       FROM users u ORDER BY (u.role = 'admin') DESC, u.name`,
    ).bind(new Date().toISOString(), new Date().toISOString()).all();

    /* Quem está na equipe do CRM e ainda NÃO tem conta de acesso.
       Eles não apareciam em lugar nenhum desta tela: a lista sai de `users`, e
       eles só existem no documento. O dono via "a equipe toda tem acesso"
       enquanto três closers não conseguiam entrar. */
    const c = await context(request);
    const comConta = new Set((results as { id: string; email: string }[]).flatMap((u) => [u.id, (u.email || "").toLowerCase()]));
    const semAcesso = c.state.members
      .filter((m) => m.active && m.id !== c.state.ownerId)
      .filter((m) => !comConta.has(m.id) && !comConta.has((m.email || "").toLowerCase()))
      .map((m) => ({ id: m.id, nome: m.name, papel: m.role, funcao: funcaoDe(m), email: m.email || "", operacoes: m.projects || [] }));

    return json({ membros: results, semAcesso });
  } catch (e) {
    return falha(e);
  }
}

export async function POST(request: Request) {
  try {
    verifyOrigin(request);
    const admin = await requireAdmin(request);
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? "");
    const userId = String(body.userId ?? "");

    // Cadastro de gente: sai do codigo e passa a ser dado. Antes disso, cada
    // pessoa nova no time exigia editar lib/auth.ts e recompilar — e quem era
    // cadastrado ali ainda assim nao entrava, porque o papel e as operacoes
    // moram no documento do CRM. As duas pontas fecham aqui, numa acao so.
    if (action === "criar") {
      const email = normalizeEmail(body.email);
      const nome = String(body.nome ?? "").trim().slice(0, 120);
      const papel = String(body.papel ?? "") as Role;
      const operacoes = Array.isArray(body.operacoes) ? body.operacoes.map((v) => String(v)) : [];
      const PAPEIS: Role[] = ["Administrador", "Gestor", "SDR", "Closer", "Suporte/CS", "Editor"];
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Informe um e-mail valido." }, 400);
      if (nome.length < 2) return json({ error: "Informe o nome da pessoa." }, 400);
      if (!PAPEIS.includes(papel)) return json({ error: "Papel invalido." }, 400);
      if (!operacoes.length) return json({ error: "Libere ao menos uma operacao." }, 400);

      // Closer precisa ver quanto fechou, então nasce com financeiro ligado — e
      // isso mostra só as vendas dos leads dele, não o faturamento da casa.
      const verValores = body.verValores === undefined ? papel === "Closer" : !!body.verValores;
      const editarTodos = !!body.editarTodos;

      const c = await context(request);
      if (c.state.members.some((m) => m.email.toLowerCase() === email)) {
        return json({ error: "Esta pessoa ja esta na equipe. Use reenviar convite." }, 400);
      }
      /* A conta tem de ser a MESMA pessoa do cadastro, e isso é o e-mail que
         diz. Sem esta pergunta, `criarUsuario` cairia no `ON CONFLICT(email)`
         e devolveria o id da conta que JÁ existe — que não é o id do cadastro
         que está sendo criado agora. */
      const contaDoEmail = await db().prepare("SELECT id, name FROM users WHERE email = ?")
        .bind(email).first<{ id: string; name: string }>();
      if (contaDoEmail) {
        return json({ error: `Este e-mail já é de uma conta (${contaDoEmail.name}). Use "ainda não entram" para ligar o acesso ao cadastro dela.` }, 400);
      }

      /* O CADASTRO PRIMEIRO, e a conta nasce com o id dele.
         Era o contrário: a conta ganhava um uuid, o `member.save` sorteava
         outro e a pessoa ficava com dois ids — um na agenda, nos cards e na
         comissão, outro no login. O CRM só não quebrava porque
         `atorDoPedido` casa as duas pontas pelo e-mail; mudar o e-mail da
         ficha, ou uma consulta que junte por id, separava a pessoa em duas.
         Foi o que aconteceu com Closer Sênior, SDR Sênior, SDR Um e João
         Dois, e o acerto está em `scripts/unificar-ids.mjs`.
         Se a criação da conta falhar daqui para baixo, a pessoa fica no
         documento SEM acesso — que é o estado que a tela já sabe mostrar (o
         bloco "ainda não entram") e resolver, com o id certo. */
      const state = mutateState(
        c.state,
        {
          type: "member.save",
          // `export` fica sempre falso: exportar é do admin, e quem decide é
          // /api/exportar, não um campo do perfil.
          payload: { name: nome, email, role: papel, projects: operacoes, active: true, allLeads: editarTodos, finance: verValores, export: false },
        },
        c.actor, c.demo,
      );
      const membroNovo = state.members.find((m) => m.email.toLowerCase() === email);
      if (!membroNovo) return json({ error: "Não consegui criar o cadastro desta pessoa." }, 500);
      await save(c, state);

      /* Closer novo nasce com a agenda ABERTA: 24h nos sete dias, para o SDR
         poder marcar com ele desde o primeiro dia. Antes a pessoa entrava com
         a grade vazia e ninguém conseguia marcar nada até ela abrir horário —
         sem erro em tela nenhuma. Só semeia o vazio: ver `lib/agenda-padrao`. */
      if (funcaoDe(membroNovo) === "Closer") await abrirAgendaSeVazia(membroNovo.id, new Date().toISOString());

      const id = await criarUsuario(email, nome, papel === "Administrador", membroNovo.id);
      if (id !== membroNovo.id) {
        return json({ error: "A conta não nasceu com o id do cadastro. A pessoa está na equipe sem acesso; ligue o acesso pelo bloco \"ainda não entram\"." }, 500);
      }

      const token = await createInvite(id, "invite", admin.id);
      const link = `${enderecoPublico(request)}/definir-senha?token=${token}`;
      const envio = await sendInviteEmail(email, link, "invite", papel);
      // O log guarda o papel e se o e-mail saiu. Nunca o endereco nem o token.
      await audit(admin, "equipe.criar", "user", id, { papel, operacoes: operacoes.length, verValores, editarTodos, entregue: envio.sent && !envio.teste });
      return json({ ok: true, id, enviado: envio.sent, link: envio.sent && !envio.teste ? null : link, motivo: envio.teste ? "endereco de teste: nao foi entregue de proposito" : envio.sent ? null : envio.reason });
    }

    /* Dar acesso a quem JÁ está na equipe.
       Diferente de "criar": aqui a pessoa existe, tem histórico, agenda e
       leads amarrados ao id dela. A conta nasce com ESSE id, e o e-mail entra
       no cadastro que já existe — nada de uma segunda ficha vazia. */
    if (action === "liberar-acesso") {
      const memberId = String(body.memberId ?? "");
      const email = normalizeEmail(body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Informe um e-mail válido." }, 400);

      const c = await context(request);
      const membro = c.state.members.find((m) => m.id === memberId && m.active);
      if (!membro) return json({ error: "Essa pessoa não está na equipe." }, 404);

      const jaExiste = await db().prepare("SELECT id, name FROM users WHERE id = ? OR email = ?")
        .bind(memberId, email).first<{ id: string; name: string }>();
      if (jaExiste) {
        return json({
          error: jaExiste.id === memberId
            ? "Essa pessoa já tem acesso. Use reenviar convite."
            : `Este e-mail já é de outra conta (${jaExiste.name}).`,
        }, 400);
      }

      const id = await criarUsuario(email, membro.name, membro.role === "Administrador", memberId);
      if (id !== memberId) return json({ error: "Não consegui criar a conta com o cadastro existente." }, 500);

      /* Aqui a pessoa JÁ ESTAVA no CRM, e pode ter a grade dela montada há
         semanas — foi o caso de Acácio, Felipe e Matheus, com 10 regras cada e
         sem conta. `abrirAgendaSeVazia` não toca em quem tem regra; abre só a
         agenda de quem nunca teve nenhuma. */
      if (funcaoDe(membro) === "Closer") await abrirAgendaSeVazia(memberId, new Date().toISOString());

      // O e-mail também entra no documento: é por ele que o aviso de call sai.
      if (membro.email !== email) {
        const state = mutateState(c.state, {
          type: "member.save",
          payload: { ...membro, email },
        }, c.actor, c.demo);
        await save(c, state);
      }

      const token = await createInvite(id, "invite", admin.id);
      const link = `${enderecoPublico(request)}/definir-senha?token=${token}`;
      const envio = await sendInviteEmail(email, link, "invite", membro.role);
      await audit(admin, "equipe.liberar-acesso", "user", id, { papel: membro.role, entregue: envio.sent && !envio.teste });
      return json({ ok: true, id, enviado: envio.sent, link: envio.sent && !envio.teste ? null : link, motivo: envio.teste ? "endereco de teste: nao foi entregue de proposito" : envio.sent ? null : envio.reason });
    }

    const alvo = await db().prepare("SELECT id,email,name,role,active FROM users WHERE id = ?").bind(userId)
      .first<{ id: string; email: string; name: string; role: string; active: number }>();
    if (!alvo) return json({ error: "Membro não encontrado." }, 404);

    if (action === "convidar") {
      const token = await createInvite(alvo.id, "invite", admin.id);
      const link = `${enderecoPublico(request)}/definir-senha?token=${token}`;
      const envio = await sendInviteEmail(alvo.email, link, "invite", alvo.role);
      await audit(admin, "equipe.convite", "user", alvo.id, { entregue: envio.sent && !envio.teste, motivo: envio.teste ? "endereco de teste: nao foi entregue de proposito" : envio.sent ? null : envio.reason });
      // Sem provedor de e-mail, o admin copia o link e repassa.
      return json({ ok: true, enviado: envio.sent, link: envio.sent && !envio.teste ? null : link, motivo: envio.teste ? "endereco de teste: nao foi entregue de proposito" : envio.sent ? null : envio.reason });
    }

    /* Link de redefinir senha.
       Diferente do convite: o convite leva quem nunca entrou, este serve para
       quem esqueceu a senha ou precisa trocar. O token é de `reset`, tem a
       validade curta de sempre, e o link volta na resposta MESMO quando o
       e-mail sai — o admin costuma estar no WhatsApp com a pessoa, e esperar
       o e-mail chegar para dizer "chegou?" é pior do que colar o link. */
    if (action === "redefinir-senha") {
      if (!alvo.active) return json({ error: "Reative o acesso antes de redefinir a senha." }, 400);
      const token = await createInvite(alvo.id, "reset", admin.id);
      const link = `${enderecoPublico(request)}/definir-senha?token=${token}`;
      const envio = await sendInviteEmail(alvo.email, link, "reset", alvo.role);
      await audit(admin, "equipe.redefinir_senha", "user", alvo.id, { entregue: envio.sent && !envio.teste, motivo: envio.teste ? "endereco de teste: nao foi entregue de proposito" : envio.sent ? null : envio.reason });
      return json({ ok: true, enviado: envio.sent, link, motivo: envio.teste ? "endereco de teste: nao foi entregue de proposito" : envio.sent ? null : envio.reason });
    }

    if (action === "desativar") {
      // O admin não se desativa: ninguém fica trancado fora do próprio CRM.
      if (alvo.id === admin.id) return json({ error: "Você não pode desativar o seu próprio acesso." }, 400);
      await db().prepare("UPDATE users SET active = 0, updated_at = ? WHERE id = ?").bind(new Date().toISOString(), alvo.id).run();
      await revokeAllSessions(alvo.id);
      await audit(admin, "equipe.desativar", "user", alvo.id);
      return json({ ok: true });
    }

    if (action === "reativar") {
      await db().prepare("UPDATE users SET active = 1, updated_at = ? WHERE id = ?").bind(new Date().toISOString(), alvo.id).run();
      await audit(admin, "equipe.reativar", "user", alvo.id);
      return json({ ok: true });
    }

    if (action === "encerrar-sessoes") {
      await revokeAllSessions(alvo.id);
      await audit(admin, "equipe.encerrar_sessoes", "user", alvo.id);
      return json({ ok: true });
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (e) {
    return falha(e);
  }
}

function falha(e: unknown) {
  const msg = e instanceof Error ? e.message : "Erro inesperado.";
  if (msg === "AUTH_REQUIRED") return json({ error: "Entre para acessar seu CRM." }, 401);
  return json({ error: msg }, msg.startsWith("Só o administrador") ? 403 : 400);
}
