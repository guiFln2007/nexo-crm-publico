// O lembrete de pagamento, por e-mail.
//
// No dia em que alguém recebe, e dois dias antes. O de dois dias antes é o que
// serve para alguma coisa: no dia, quem não separou o dinheiro já está
// atrasado.
//
// Ele vai para os DONOS da operação — não para quem recebe. O e-mail carrega
// salário e chave Pix, e esse é exatamente o dado que não pode circular: é por
// isso que o destinatário padrão são os sócios da divisão, e a aba só deixa
// trocar por quem quem administra escolher.
//
// NADA AQUI SAI NA MÁQUINA. O envio passa por `lib/email.ts`, que sem
// `RESEND_API_KEY` guarda a mensagem na fila e não entrega — e no ambiente
// local a chave é vazia de propósito. O caminho fica pronto e inerte.
import { enviar } from "./email";
import { chaveDoLembrete, destinatariosDoLembrete, diaDoPagamento, folhaVazia, lembretesDoDia, mesDe, montarFolha, type Folha, type LinhaDaFolha } from "./pagamentos";
import type { State } from "./crm";

const dinheiro = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const escapar = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string));

/**
 * O corpo do aviso de UMA pessoa.
 *
 * Um e-mail por pessoa, e não um resumo da folha inteira: a idempotência é por
 * pessoa e por mês (a chave da fila), então um aviso que junta todo mundo
 * precisaria ser reenviado inteiro sempre que alguém novo entrasse na data —
 * e aí quem já tinha sido avisado receberia de novo.
 */
export function corpoDoLembrete(linha: LinhaDaFolha, quando: "hoje" | "em2dias", mes: string) {
  const p = linha.pessoa;
  const titulo = quando === "hoje"
    ? `Pagamento hoje: ${p.nome}`
    : `Pagamento em 2 dias: ${p.nome}`;
  const abertura = quando === "hoje"
    ? `Hoje é o dia de pagar ${p.nome}.`
    : `Em dois dias (${linha.vence.split("-").reverse().join("/")}) é o dia de pagar ${p.nome}.`;

  const linhas: [string, string][] = [
    ["Função", p.funcao || "Não informada"],
    ["Salário fixo", dinheiro(linha.salarioCents)],
    ["Comissão de " + mes, dinheiro(linha.comissaoCents)],
    ["Total", dinheiro(linha.totalCents)],
    ["Pix / forma", p.pix || "Não cadastrado"],
  ];
  if (p.observacao) linhas.push(["Observação", p.observacao]);

  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:0;background:#f4f5f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border:1px solid #e4e6ea;border-radius:12px;padding:32px;font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e2430">
<tr><td>
<p style="margin:0 0 6px;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#8a93a3">Nexo CRM · Folha</p>
<h1 style="margin:0 0 18px;font-size:21px;font-weight:600;letter-spacing:-.3px">${escapar(titulo)}</h1>
<p style="margin:0 0 20px;color:#4a5365">${escapar(abertura)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">
${linhas.map(([k, v]) => `<tr><td style="padding:7px 0;color:#8a93a3;width:40%">${escapar(k)}</td><td style="padding:7px 0;text-align:right;font-weight:600">${escapar(v)}</td></tr>`).join("")}
</table>
<p style="margin:22px 0 0;padding-top:18px;border-top:1px solid #eef0f3;font-size:12px;color:#8a93a3">
  Este aviso vai só para quem administra a operação. O valor e a chave Pix não são enviados a mais ninguém.
</p>
</td></tr></table>
</td></tr></table>
</body></html>`;

  const text = [titulo, "", abertura, "", ...linhas.map(([k, v]) => `${k}: ${v}`)].join("\n");
  return { assunto: titulo, html, text };
}

/**
 * Manda o que o dia pede. Devolve o que saiu, para o cron poder registrar.
 *
 * Roda sem fazer nada quando o switch está desligado — que é como ele nasce.
 */
export async function avisarPagamentosDoDia(state: State, hoje: string): Promise<{
  enviados: number; pulados: number; motivo?: string;
}> {
  const folha: Folha = state.folha ?? folhaVazia();
  if (!folha.lembreteLigado) return { enviados: 0, pulados: 0, motivo: "o lembrete está desligado" };

  const socios = (state.divisao?.socios ?? []) as { email?: string }[];
  const para = destinatariosDoLembrete(folha, socios);
  if (!para.length) return { enviados: 0, pulados: 0, motivo: "nenhum destinatário configurado" };

  const mes = hoje.slice(0, 7);
  /* A folha do mês do VENCIMENTO. Quem vence dia 2 e é avisado dia 31 está
     sendo avisado do mês seguinte: por isso os dois meses são montados, e cada
     linha sabe de qual mês ela é. */
  const proximoMes = mesDe(new Date(Date.parse(`${hoje}T12:00:00Z`) + 3 * 86_400_000).toISOString());
  const meses = [...new Set([mes, proximoMes])];

  let enviados = 0, pulados = 0;
  for (const m of meses) {
    /* Sem comissão aqui: este caminho não fala com o banco de vendas. O número
       da comissão entra quando o cron chama, passando o mapa pronto — e no
       lembrete o que importa é a data e o Pix. */
    const linhas = montarFolha({ folha, mes: m, comissaoPorMembro: new Map() });
    for (const { linha, quando } of lembretesDoDia(linhas, hoje)) {
      const { assunto, html, text } = corpoDoLembrete(linha, quando, m);
      for (const destino of para) {
        const r = await enviar({
          /* UM POR PESSOA, POR MÊS, POR GATILHO — e por destinatário, senão o
             segundo sócio nunca receberia. É a fila que garante: chave
             repetida não entra (`INSERT OR IGNORE`). */
          chave: `${chaveDoLembrete(linha.pessoa.id, m, quando)}:${destino}`,
          tipo: "lembrete de pagamento",
          para: destino, assunto, html, texto: text,
        });
        if (r.estado === "enviado" || r.estado === "pendente") enviados += 1;
        else pulados += 1;
      }
    }
  }
  return { enviados, pulados };
}

/** O dia em que uma pessoa recebe num mês — reexportado para o cron. */
export { diaDoPagamento };
