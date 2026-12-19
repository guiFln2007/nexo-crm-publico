// O histórico da agenda, do gesto ao desfazer.
//
// O que este teste precisa provar é uma coisa só: depois de desfazer, o banco
// volta a ser EXATAMENTE o que era antes da mudança. Não "parecido" — igual,
// faixa por faixa. É por isso que ele fotografa o estado antes, aplica,
// confere que mudou, desfaz e compara com a primeira foto.
//
// Também confere as duas recusas que protegem o histórico: desfazer duas
// vezes a mesma linha, e desfazer uma linha que já tem outra por cima.
//
//   node scripts/teste-agenda-historico.mjs --base=https://... [--local]
import {chromium} from "playwright";
import {comContasDeAuditoria} from "./com-auditoria.mjs";

const arg = (n, d) => {const a = process.argv.find((x) => x.startsWith("--" + n + "=")); return a ? a.slice(n.length + 3) : d;};
const BASE = arg("base", "https://nexo-crm.nexoborba.workers.dev").replace(/\/$/, "");
const LOCAL = process.argv.includes("--local");

const falhas = [];
const anota = (ok, texto) => {console.log(`  ${ok ? "ok    " : "FALHOU"} ${texto}`); if (!ok) falhas.push(texto);};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/* A quarta-feira da semana que vem: dia futuro, sem call marcada, e longe da
   agenda real dos closers — o teste roda na conta de auditoria, mas a data
   evita qualquer esbarrão. */
function quartaQueVem() {
  const d = new Date(Date.now() + 7 * 86_400_000);
  while (d.getUTCDay() !== 3) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

await comContasDeAuditoria(async (vars) => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({viewport: {width: 1440, height: 900}, ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo"});
  const p = await ctx.newPage();
  p.setDefaultTimeout(30_000);
  try {
    await p.goto(BASE + "/", {waitUntil: "domcontentloaded"});
    await p.waitForSelector(".boot input, .app", {timeout: 60_000});
    if (!(await p.locator(".app").count())) {
      const c = p.locator(".boot input");
      await c.nth(0).fill(vars.AUDIT_CLOSER_EMAIL);
      await c.nth(1).fill(vars.AUDIT_CLOSER_SENHA);
      await p.getByRole("button", {name: /^\s*entrar/i}).first().click();
      await p.waitForSelector(".app", {timeout: 60_000});
    }
    await dormir(2000);

    const api = async (corpo) => {
      const r = await p.request.post(BASE + "/api/agenda", {data: corpo, headers: {origin: BASE}});
      const j = await r.json().catch(() => ({}));
      return {status: r.status(), ...j};
    };
    const dia = quartaQueVem();
    /* A foto do dia: o que a API devolve para aquela data, que é a mesma
       coisa que a grade desenha. */
    const foto = async () => {
      const r = await p.request.get(`${BASE}/api/agenda?de=${dia}&ate=${dia}`);
      const j = await r.json();
      const minha = (j.closers || []).find((c) => c.nome?.includes("Auditoria")) || {};
      return JSON.stringify((j.janelasPorDia?.[dia]?.[minha.id] ?? []).map((x) => [x.inicio, x.fim]));
    };

    console.log(`\nAgenda de ${dia}`);
    const antes = await foto();
    anota(true, `estado inicial: ${antes}`);

    // 1. uma liberação que se repete toda quarta
    const r1 = await api({acao: "disponibilidade.aplicar", data: dia, inicio: "14:00", fim: "17:00", ligar: true, repetir: true});
    anota(r1.status === 200, `liberou 14:00-17:00 de toda quarta (HTTP ${r1.status})`);
    const depois = await foto();
    anota(depois !== antes, `o dia mudou: ${depois}`);

    // 2. a linha aparece no histórico, e é a que pode ser desfeita
    const h1 = await api({acao: "historico.listar"});
    const linha = (h1.linhas || [])[0];
    anota(!!linha, `o histórico registrou (${linha?.resumo || "nada"})`);
    anota(!!linha?.podeDesfazer, "a mudança mais nova pode ser desfeita");
    anota(/toda quarta/.test(linha?.resumo || ""), `o resumo diz até onde vai: "${linha?.resumo}"`);

    // 3. uma segunda mudança no mesmo dia trava o desfazer da primeira
    const r2 = await api({acao: "disponibilidade.aplicar", data: dia, inicio: "18:00", fim: "19:00", ligar: true, repetir: true});
    anota(r2.status === 200, `segunda mudança no mesmo dia (HTTP ${r2.status})`);
    const h2 = await api({acao: "historico.listar"});
    const velha = (h2.linhas || []).find((l) => l.id === linha?.id);
    anota(velha && !velha.podeDesfazer, "a primeira deixou de poder ser desfeita (há uma mais nova)");
    const recusa = await api({acao: "historico.desfazer", id: linha?.id});
    anota(recusa.status === 409 && /mais nova/.test(recusa.error || ""), `e o servidor recusa: ${recusa.error}`);

    /* 4. Desfazer da mais nova para a mais antiga devolve o estado inicial.
       A lista é relida a cada volta porque é isso que a pessoa faz: desfaz
       uma, olha a lista de novo, desfaz a seguinte. */
    for (let volta = 0; volta < 6; volta += 1) {
      const h = await api({acao: "historico.listar"});
      const proxima = (h.linhas || []).find((x) => x.podeDesfazer);
      if (!proxima) break;
      const d = await api({acao: "historico.desfazer", id: proxima.id});
      if (d.status !== 200) {anota(false, `desfazer ${proxima.resumo}: ${d.error}`); break;}
    }
    const voltou = await foto();
    anota(voltou === antes, `desfeito tudo, o dia voltou a ser o que era (${voltou})`);

    // 5. desfazer duas vezes não faz nada de novo
    const h3 = await api({acao: "historico.listar"});
    const jaDesfeita = (h3.linhas || []).find((l) => l.desfeitoEm);
    const denovo = await api({acao: "historico.desfazer", id: jaDesfeita?.id});
    anota(denovo.status === 409 && /já foi desfeita/.test(denovo.error || ""), `desfazer de novo é recusado: ${denovo.error}`);

    // 6. a tela: o botão abre o painel e lista as linhas
    await p.goto(BASE + "/#agenda", {waitUntil: "domcontentloaded"});
    await p.waitForSelector(".app", {timeout: 60_000});
    await dormir(2500);
    const botao = p.locator(".cal-hist-abrir");
    anota(await botao.count() > 0, "o botão de histórico existe na barra da Agenda");
    if (await botao.count()) {
      await botao.click();
      anota(await p.locator(".cal-hist").count() > 0, "o painel abriu");
      /* Esperar a RESPOSTA, e não um tempo fixo: com o worker frio a lista
         demora mais de um segundo, e contar antes dela dava "0 mudanças"
         num painel que estava certo. */
      await p.waitForSelector(".cal-hist-lista > article, .cal-hist-vazio", {timeout: 20_000}).catch(() => null);
      const itens = await p.locator(".cal-hist-lista > article").count();
      anota(itens > 0, `o painel lista ${itens} mudança(s)`
        + (itens ? "" : ` — o painel diz: ${(await p.locator(".cal-hist-lista").innerText().catch(() => "?")).slice(0, 160)}`));
      await p.keyboard.press("Escape");
      await dormir(500);
      anota(await p.locator(".cal-hist").count() === 0, "o Esc fecha o painel");
    }
      /* 7. A proteção contra remoção acidental: tirar uma faixa que se
         repete toda semana tem de passar por uma pergunta que diz até onde
         ela vai. Um clique só não pode apagar a quarta-feira inteira. */
      await api({acao: "disponibilidade.aplicar", data: dia, inicio: "14:00", fim: "16:00", ligar: true, repetir: true});
      await p.goto(`${BASE}/#agenda`, {waitUntil: "domcontentloaded"});
      await p.waitForSelector(".app", {timeout: 60_000});
      await dormir(2500);
      // Anda até a semana do dia de teste.
      for (let i = 0; i < 3 && !(await p.locator(`.cal-bloco.disponivel`).count()); i += 1) {
        await p.getByRole("button", {name: "Próximo"}).click().catch(() => null);
        await dormir(1200);
      }
      const livre = p.locator(".cal-bloco.disponivel").first();
      if (!(await livre.count())) anota(false, "nenhum bloco disponível na tela para testar a remoção");
      else {
        await livre.click();
        await dormir(800);
        anota(await p.locator(".cal-cartao").count() > 0, "clicar num horário liberado abre o cartão dele");
        // Repetição em "toda semana": a remoção passa a alcançar outras datas.
        await p.locator(".cal-cartao select[aria-label='Repetição']").selectOption("semana").catch(() => null);
        await dormir(400);
        await p.locator(".cal-cartao-pe .btn.perigo").first().click();
        await dormir(600);
        const perguntou = await p.locator(".cal-cartao-confirma").count() > 0;
        anota(perguntou, "remover uma faixa que se repete pergunta antes");
        if (perguntou) {
          const aviso = await p.locator(".cal-cartao-confirma .cal-cartao-nota").innerText();
          anota(/toda .*-feira|toda quarta/i.test(aviso), `e diz até onde vai: "${aviso}"`);
          await p.locator(".cal-cartao-confirma .btn").first().click(); // Cancelar
          await dormir(500);
          anota(await p.locator(".cal-cartao-confirma").count() === 0, "o Cancelar volta ao cartão, sem apagar nada");
          const aindaLa = await p.request.get(`${BASE}/api/agenda?de=${dia}&ate=${dia}`).then((r) => r.text());
          anota(aindaLa.includes("14:00"), "e o horário continua no banco");
        }
        await p.keyboard.press("Escape");
        await dormir(400);
      }
      // devolve o dia ao estado de antes
      for (let volta = 0; volta < 8; volta += 1) {
        const h = await api({acao: "historico.listar"});
        const proxima = (h.linhas || []).find((x) => x.podeDesfazer);
        if (!proxima) break;
        await api({acao: "historico.desfazer", id: proxima.id});
      }
      anota(await foto() === antes, "o dia voltou ao estado inicial no fim do teste");
  } catch (e) {
    anota(false, `ERRO ${e.message.slice(0, 180)}`);
    await p.screenshot({path: "auditoria-celular/agenda-historico-erro.png"}).catch(() => null);
  }
  await ctx.close();
  await browser.close();
}, {local: LOCAL});

console.log("");
if (!falhas.length) console.log("histórico da agenda: grava, lista, desfaz e repõe o estado exato.");
else {console.log(`${falhas.length} falha(s):`); for (const f of falhas) console.log(`  ${f}`);}
process.exitCode = falhas.length ? 1 : (process.exitCode ?? 0);
