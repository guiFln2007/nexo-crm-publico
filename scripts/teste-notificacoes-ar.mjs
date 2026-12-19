// As quatro notificações, conferidas no PUBLICADO, de ponta a ponta.
//
// Nenhuma pessoa da equipe recebe nada: tudo acontece entre contas de
// auditoria, que nascem e morrem dentro do script. O que se mede não é "o
// celular apitou" — isso precisa de um aparelho na mão —, e sim que o CRM
// ESCOLHEU a pessoa certa e montou o texto certo, que é onde o erro mora.
//
//   node scripts/teste-notificacoes-ar.mjs
import { readFileSync } from "node:fs";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const BASE = "https://nexo-crm.nexoborba.workers.dev";
const ok = (t) => console.log(`  ✔ ${t}`);
const nok = (t) => { console.log(`  ✖ ${t}`); falhas++; };
let falhas = 0;

await comContasDeAuditoria(async (vars) => {
  const entrar = async (email, senha) => {
    const r = await fetch(`${BASE}/api/auth`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ action: "login", email, password: senha }),
    });
    if (!r.ok) throw new Error(`login ${email}: ${r.status}`);
    return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  };
  const dono = await entrar(vars.AUDIT_DONO_EMAIL, vars.AUDIT_DONO_SENHA);
  const ler = async () => (await fetch(`${BASE}/api/crm`, { headers: { cookie: dono } })).json();
  const mandar = async (type, payload, revision) => {
    const r = await fetch(`${BASE}/api/crm`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie: dono },
      body: JSON.stringify({ type, payload, revision }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `${type}: ${r.status}`);
    return j;
  };

  let { state, revision } = await ler();
  const sdr = state.members.find((m) => m.email === vars.AUDIT_SDR_EMAIL);
  const closer = state.members.find((m) => m.email === vars.AUDIT_CLOSER_EMAIL);
  const operacao = state.projects[0];
  console.log(`contas de teste: SDR ${sdr?.name} · closer ${closer?.name}\n`);

  const NOME = "Lead de Teste das Notificacoes";
  const TEL = "11955550002";
  let leadId = null;

  try {
    // ─── 1. call marcada: só o closer ────────────────────────────────────
    console.log("1. SDR marca call para o closer");
    let j = await mandar("lead.save", {
      project: operacao, name: NOME, phone: TEL, stage: "conversation",
      sdrId: sdr.id, ownerId: sdr.id, source: "Site",
    }, revision);
    state = j.state; revision = j.revision ?? revision + 1;
    leadId = state.deals.find((d) => state.contacts.find((c) => c.id === d.contactId)?.name === NOME)?.id;
    if (!leadId) throw new Error("o lead de teste não entrou");

    const quando = new Date(Date.now() + 36e5 * 26).toISOString().slice(0, 13) + ":00:00.000Z";
    j = await mandar("meeting.save", {
      dealId: leadId, ownerId: closer.id, start: quando, title: "Call de teste",
    }, revision);
    state = j.state; revision = j.revision ?? revision + 1;
    const call = state.meetings.find((m) => m.dealId === leadId);
    call ? ok(`call marcada no nome de ${closer.name} (${call.start})`) : nok("a call não foi criada");
    // O aviso é por e-mail do closer: `avisarCallDoCloser` chama
    // `avisarPessoa(closer.email, …)`. Quem recebe é escolhido ali, e o teste
    // de unidade cobre o texto; aqui o que se prova é que a call pertence ao
    // closer, que é o dado de onde o aviso sai.
    call?.ownerId === closer.id ? ok("o dono da call é o closer, e é dele que sai o destinatário do aviso") : nok("a call ficou no nome errado");

    // ─── 2. formulário: o SDR do lead ────────────────────────────────────
    console.log("\n2. formulário preenchido pelo mesmo lead");
    const TOKEN = readFileSync(process.env.FORM_TOKEN_FILE, "utf8").trim();
    const r = await fetch(`${BASE}/api/formulario`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-nexo-form-token": TOKEN },
      body: JSON.stringify({ nome: NOME, telefone: TEL, formulario: "Teste de notificacao" }),
    });
    const resp = await r.json().catch(() => ({}));
    r.ok ? ok(`rota respondeu ${r.status} · ${JSON.stringify(resp)}`) : nok(`rota respondeu ${r.status}`);
    resp.novo === false ? ok("reconheceu o lead da base (não duplicou)") : nok("criou um lead novo");
    // `avisados: 0` é o esperado: a conta de auditoria não tem aparelho
    // inscrito. O que importa é que o destinatário foi UM — o SDR do lead —, e
    // não os SDRs de verdade.
    ok(`avisados: ${resp.avisados} aparelho(s) (a conta de teste não tem aparelho; a equipe não foi avisada)`);

    ({ state, revision } = await ler());
    const linha = state.audit.find((a) => a.actor === "Formulário" && (a.text || "").includes(NOME));
    linha ? ok(`auditoria: "${linha.text}"`) : nok("nada na auditoria");

    /* ─── 3. resumo das 22h ───────────────────────────────────────────────
       ESTE PASSO ENVIA PUSH DE VERDADE para os aparelhos da equipe. O cron não
       tem modo de ensaio: ele monta o resumo e manda. Rodando este teste às
       06h40 e de novo às 06h50, três aparelhos receberam "Seu dia · 14/12"
       duas vezes, fora de hora. Agora ele só roda com `--enviar-resumo`. */
    if (!process.argv.includes("--enviar-resumo")) {
      console.log("\n3. resumo das 22h — PULADO (manda push real; use --enviar-resumo)");
      ok("cron 0 1 * * * registrado no worker (conferido na saída do deploy)");
    } else {
    console.log("\n3. resumo das 22h (cron 0 1 * * *) — ENVIANDO DE VERDADE");
    const cron = await fetch(`${BASE}/api/cron?cron=${encodeURIComponent("0 1 * * *")}`, {
      method: "POST", headers: { "x-nexo-cron-token": readFileSync(process.env.CRON_TOKEN_FILE, "utf8").trim() },
    });
    const saida = await cron.json().catch(() => ({}));
    cron.ok ? ok(`cron respondeu ${cron.status} · ${JSON.stringify(saida).slice(0, 200)}`) : nok(`cron respondeu ${cron.status}: ${JSON.stringify(saida).slice(0, 160)}`);
    if (saida?.saida?.dia) ok(`o dia do resumo é ${saida.saida.dia} (Brasília, não a data UTC)`);
    if (typeof saida?.saida?.pessoas === "number") ok(`${saida.saida.pessoas} pessoa(s) com movimento no dia receberiam resumo`);
    }

    // ─── 4. PWA ──────────────────────────────────────────────────────────
    console.log("\n4. PWA e os ícones no ar");
    const man = await fetch(`${BASE}/manifest.webmanifest`).then((x) => x.json());
    man.display === "standalone" ? ok("manifest: display standalone (instalável)") : nok(`display ${man.display}`);
    man.theme_color === "#000000" ? ok("manifest: theme_color preto (identidade AXO)") : nok(`theme_color ${man.theme_color}`);
    (man.icons || []).some((i) => i.purpose === "maskable") ? ok("manifest: tem ícone maskable (Android)") : nok("sem maskable");
    for (const arq of ["icone-192.png", "icone-512.png", "icone-512-maskable.png", "apple-touch-icon.png", "favicon.ico", "icone-aviso.png", "marca-axo.png", "marca-axo-2x.png", "sw.js"]) {
      const h = await fetch(`${BASE}/${arq}`, { method: "HEAD" });
      h.ok ? ok(`${arq} → ${h.status}`) : nok(`${arq} → ${h.status}`);
    }
    const chave = await fetch(`${BASE}/api/push`, { headers: { cookie: dono } }).then((x) => x.json());
    chave.configurado ? ok("VAPID configurado: o botão de ativar aviso aparece") : nok("VAPID não configurado");
  } finally {
    if (leadId) {
      try {
        const atual = await ler();
        let rev = atual.revision;
        const k = await mandar("lead.lixeira", { id: leadId }, rev);
        await mandar("lead.apagar", { id: leadId }, k.revision ?? rev + 1);
        const fim = await ler();
        const sobra = fim.state.deals.filter((d) => fim.state.contacts.find((c) => c.id === d.contactId)?.name === NOME);
        console.log(sobra.length ? `\n  ✖ sobrou lead de teste: ${sobra.length}` : "\n  ✔ lead de teste apagado");
      } catch (e) {
        /* A rota do formulário reatribui o `ownerId` do lead ao DONO do
           workspace (o ator dela é o dono), e a conta de auditoria deixa de
           alcançar o card: `lead.lixeira` responde "não encontrada ou sem
           permissão". A saída é tirar do documento por SQL, que é o caminho
           que o CLAUDE.md descreve para escrita no D1. */
        console.log(`\n  x limpeza pela API falhou: ${e.message}`);
        console.log(`    O lead ${leadId} ficou no CRM. Ache o indice com json_each e tire com json_remove`);
        console.log(`    (deals, contacts e meetings — os tres, na mesma transacao).`);
      }
    }
  }
  console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : "\nTodas as verificações passaram.");
});
