// A porta de entrada do formulário: a página de captura chama aqui.
//
// Público no sentido de "não tem sessão", mas não aberto: exige o token
// `FORM_TOKEN` no cabeçalho, comparado em tempo constante — igual ao do cron.
// Sem token configurado a rota responde 503 em vez de aceitar qualquer coisa.
//
// A gravação mora em `lib/formulario-gravar.ts`, a mesma da página de
// aplicação (`/api/aplicacao`). O aviso sai DEPOIS da gravação.
import { env } from "cloudflare:workers";
import { avisoDoFormulario, lerEntrada, mesmoToken, quemAvisar } from "@/lib/formulario";
import { gravarFormulario } from "@/lib/formulario-gravar";
import { registrarResposta } from "@/lib/formularios-respostas";
import { avisarPessoa, pushConfigurado } from "@/lib/push";

export const dynamic = "force-dynamic";

const json = (d: unknown, s = 200) => Response.json(d, { status: s, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const esperado = (env as unknown as Record<string, string | undefined>).FORM_TOKEN ?? "";
  if (!esperado) return json({ error: "FORM_TOKEN não configurado." }, 503);
  if (!mesmoToken((request.headers.get("x-nexo-form-token") ?? "").trim(), esperado)) {
    return json({ error: "Token inválido." }, 401);
  }

  let corpo: unknown;
  try { corpo = await request.json(); } catch { return json({ error: "Corpo inválido." }, 400); }
  const lido = lerEntrada(corpo);
  if (!lido.ok) return json({ error: lido.motivo }, 422);
  const d = lido.dados;

  const r = await gravarFormulario(d);
  if (!r.ok) return json({ error: r.erro }, r.status);
  const salvo = r.gravado;

  // ----- daqui para baixo nada pode derrubar a resposta: o lead já entrou -----
  // O envio em si, para a tela Formulários. Página externa não tem score.
  try {
    await registrarResposta({
      formulario: d.formulario || "Formulário externo", operacao: salvo.operacao, dealId: salvo.dealId,
      nome: d.nome, email: d.email ?? null, telefone: d.telefone ?? null, instagram: d.instagram ?? null,
      score: null, respostas: [], utm: {}, origem: d.origem ?? null,
    });
  } catch (e) { console.error("formulario_respostas:", e instanceof Error ? e.message : e); }

  let avisados = 0;
  if (pushConfigurado()) {
    const aviso = avisoDoFormulario(d, salvo.jaEra);
    for (const pessoa of quemAvisar(salvo.state, salvo.dono)) {
      try {
        const envio = await avisarPessoa(pessoa.email, aviso);
        if (envio.enviados > 0) avisados += 1;
      } catch { /* o aviso é reforço; o lead está salvo */ }
    }
  }

  return json({ ok: true, dealId: salvo.dealId, novo: !salvo.jaEra, avisados });
}
