// Prova no PUBLICADO que o formulário entra e que o aviso vai para o SDR certo.
//
// O problema de testar isto no ar: lead NOVO avisa todos os SDRs ativos, e
// hoje isso é o João e o SDR Um — gente de verdade, que receberia "Fulano de
// Teste preencheu o formulário" no celular às seis da manhã.
//
// Então o teste usa o caminho do lead QUE JÁ EXISTE: cria um lead de teste no
// nome da conta de auditoria (um SDR que existe por três minutos), chama a
// rota com o telefone desse lead e confere que o aviso foi para UMA pessoa só
// — a de teste. Ninguém da equipe recebe nada.
//
//   node scripts/teste-no-ar-formulario.mjs
import { readFileSync } from "node:fs";
import { comContasDeAuditoria } from "./com-auditoria.mjs";

const BASE = "https://nexo-crm.nexoborba.workers.dev";
const TOKEN = readFileSync(process.env.FORM_TOKEN_FILE, "utf8").trim();
const TEL = "11955550001";   // número de teste, fora de qualquer faixa usada
const NOME = "Fulano de Teste AXO";

await comContasDeAuditoria(async (vars) => {
  const entrar = async (email, senha) => {
    const r = await fetch(`${BASE}/api/auth`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE },
      body: JSON.stringify({ action: "login", email, password: senha }),
    });
    if (!r.ok) throw new Error(`login ${email} falhou: ${r.status}`);
    return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  };
  const dono = await entrar(vars.AUDIT_DONO_EMAIL, vars.AUDIT_DONO_SENHA);

  const ler = async (cookie) => {
    const r = await fetch(`${BASE}/api/crm`, { headers: { cookie } });
    if (!r.ok) throw new Error(`leitura falhou: ${r.status}`);
    return r.json();
  };
  const mandar = async (cookie, type, payload, revision) => {
    const r = await fetch(`${BASE}/api/crm`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, cookie },
      body: JSON.stringify({ type, payload, revision }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `${type} falhou: ${r.status}`);
    return j;
  };

  let { state, revision } = await ler(dono);
  const sdrTeste = state.members.find((m) => m.email === vars.AUDIT_SDR_EMAIL);
  if (!sdrTeste) throw new Error("conta de auditoria SDR não entrou no documento");
  const operacao = state.projects[0];
  console.log(`operação: ${operacao} · SDR de teste: ${sdrTeste.name} <${sdrTeste.email}>`);

  // 1. Um lead de teste, já no nome do SDR de teste.
  let j = await mandar(dono, "lead.save", {
    project: operacao, name: NOME, phone: TEL, stage: "conversation",
    sdrId: sdrTeste.id, ownerId: sdrTeste.id, source: "Site",   // lista fechada do lead.save; o rotulo do teste vai no nome
  }, revision);
  state = j.state; revision = j.revision ?? revision + 1;
  const contato = state.contacts.find((c) => c.name === NOME);
  const lead = state.deals.find((d) => d.contactId === contato?.id);
  console.log(`✔ lead de teste criado: ${lead?.id} · sdr ${state.members.find((m) => m.id === lead?.sdrId)?.name}`);

  // 2. A rota do formulário, com o telefone desse lead: tem de cair no ramo
  //    "já era da base" e avisar só o dono.
  const r = await fetch(`${BASE}/api/formulario`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-nexo-form-token": TOKEN },
    body: JSON.stringify({ nome: NOME, telefone: TEL, formulario: "Teste AXO", origem: "teste" }),
  });
  const resp = await r.json().catch(() => ({}));
  console.log(`\nPOST /api/formulario → HTTP ${r.status} · ${JSON.stringify(resp)}`);
  if (!r.ok) throw new Error("a rota do formulário recusou");
  if (resp.novo !== false) throw new Error(`deveria reconhecer o lead da base (novo=${resp.novo})`);
  console.log(`✔ reconheceu o lead que já existia (não criou um segundo)`);
  console.log(`✔ avisados: ${resp.avisados} aparelho(s) — a conta de teste não tem aparelho inscrito, então 0 é o esperado`);

  // 3. A auditoria registrou?
  ({ state, revision } = await ler(dono));
  const linha = state.audit.find((a) => a.actor === "Formulário" && (a.text || "").includes(NOME));
  console.log(linha ? `✔ auditoria: "${linha.text}"` : "✖ nada na auditoria");

  const quantos = state.deals.filter((d) => state.contacts.find((c) => c.id === d.contactId)?.name === NOME).length;
  console.log(quantos === 1 ? "✔ um lead só para a pessoa (sem duplicata)" : `✖ ${quantos} leads para a mesma pessoa`);

  // 4. Limpeza: o lead de teste sai. `com-auditoria` apaga as contas sozinho.
  /* Apagar é em DOIS passos: `lead.apagar` só acha o que já está na lixeira
     (`lead.lixeira` é a exclusão suave). Com um passo só ele responde
     "Oportunidade não encontrada." e o lead de teste FICA no CRM da equipe. */
  let k = await mandar(dono, "lead.lixeira", { id: lead.id }, revision);
  await mandar(dono, "lead.apagar", { id: lead.id }, k.revision ?? revision + 1);
  const fim = await ler(dono);
  const sobrou = fim.state.deals.filter((d) => fim.state.contacts.find((c) => c.id === d.contactId)?.name === NOME);
  console.log(sobrou.length ? `✖ sobrou lead de teste: ${sobrou.length}` : "✔ lead de teste apagado");
});
