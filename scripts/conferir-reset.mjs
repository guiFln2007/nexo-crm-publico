// Confere o que o reset fez, pelas MESMAS rotas que a tela usa.
//
// Três perguntas, e as três têm resposta certa e errada:
//
//   1. Desempenho zerou? (tem de estar vazio)
//   2. O dinheiro continua? (o faturamento do mês NÃO muda com o reset)
//   3. Lead novo conta? (cadastra um, confere que apareceu, apaga)
//
//   node scripts/conferir-reset.mjs
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d; };
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const real = (c) => (Number(c || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

await comContasDeAuditoria(async (vars) => {
  const entrar = await fetch(`${BASE}/api/auth`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ action: "login", email: vars.AUDIT_DONO_EMAIL, password: vars.AUDIT_DONO_SENHA }),
  });
  if (!entrar.ok) throw new Error(`login falhou: ${entrar.status}`);
  const cookie = (entrar.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const pegar = async (rota) => {
    const r = await fetch(`${BASE}${rota}`, { headers: { cookie } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${rota}: ${j.error || r.status}`);
    return j;
  };

  const hoje = new Date().toISOString().slice(0, 10);
  const mes = `${hoje.slice(0, 8)}01`;

  // 1. Desempenho
  const d = await pegar(`/api/desempenho?de=${mes}&ate=${hoje}`);
  const linhas = [...(d.closers ?? []), ...(d.sdrs ?? [])];
  /* A COMISSÃO fica FORA desta soma, de propósito.
     O reset zera a CONTAGEM — call, WIN, LOSS —, e desde 28/11 ele não zera
     mais a comissão: comissão é o que alguém recebe, e um corte de data feito
     para esconder call de teste não pode esconder pagamento. Somar a coluna
     Comissão aqui faria esta conferência acusar "o reset não pegou" toda vez
     que a operação vendesse. */
  const contagem = (p) => Object.entries(p)
    .filter(([k, v]) => typeof v === "number" && k !== "comissaoCents")
    .reduce((a, [, v]) => a + v, 0);
  const soma = linhas.reduce((v, p) => v + contagem(p), 0);
  const comissao = linhas.reduce((v, p) => v + (p.comissaoCents ?? 0), 0);
  console.log(`1. Desempenho de ${mes} a ${hoje}: ${d.closers?.length ?? 0} closer(s) e ${d.sdrs?.length ?? 0} SDR(s) na tabela`);
  console.log(`   contagem (call, WIN, LOSS, líquido) = ${soma} — tem de ser 0 depois do reset`);
  console.log(`   comissão = ${(comissao / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} — NÃO segue o reset, e por isso não é zero`);

  // 2. O dinheiro
  const dash = await pegar(`/api/dashboard?de=${mes}&ate=${hoje}`);
  console.log(`2. Faturamento do mês na Visão geral: ${real(dash.financeiro?.liquidoCents)} (bruto ${real(dash.financeiro?.receitaCents)}) · ${dash.financeiro?.vendas ?? dash.vendas ?? "?"} venda(s)`);

  // 3. Lead novo conta
  /* A revisão é lida IMEDIATAMENTE antes de cada comando: o CRM usa revisão
     otimista, e qualquer leitura no meio (ou a importação de venda rodando no
     cron) move o número — o comando volta CONFLICT por nada. */
  const mandar = async (type, payload) => {
    const { revision } = await pegar("/api/crm");
    const r = await fetch(`${BASE}/api/crm`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify({ type, payload, revision }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${type}: ${j.error || r.status}`);
    return j;
  };

  const marca = `Conferência do reset ${Date.now()}`;
  let criado = null;
  try {
    const j = await mandar("lead.save", {
            name: marca,
      /* Telefone diferente a cada rodada: o contato do lead de conferência
         anterior continua no documento (mandar o card para a lixeira não apaga
         o contato), e o servidor recusa telefone repetido — que é justamente a
         regra que se quer ter. */
      phone: `1190000${String(Date.now()).slice(-4)}`, source: "Instagram",
      project: (await pegar("/api/crm")).state.projects[0],
    });
    criado = j.state.deals.find((x) => x.id && (j.state.contacts.find((c) => c.id === x.contactId)?.name === marca));
    const dpois = await pegar(`/api/desempenho?de=${mes}&ate=${hoje}`);
    const m = await pegar(`/api/metricas?de=${mes}&ate=${hoje}`);
    console.log(`3. Depois de cadastrar um lead: ${j.state.deals.length} card(s) na tela · Desempenho com ${(dpois.sdrs ?? []).length} SDR(s) · Métricas contando ${m.totais?.leads ?? m.leads ?? "?"} lead(s)`);
  } finally {
    if (criado) {
      await mandar("lead.lixeira", { dealId: criado.id }).catch(() => {});
      console.log("   (o lead de conferência foi removido)");
    }
  }
});
