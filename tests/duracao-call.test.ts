// A duração da call tem UMA fonte.
//
// Em 27/11 o e-mail da simulação dizia "45 minutos" para uma call que o CRM
// marca de uma hora. Não era bug de e-mail: cada ponto do código tinha o seu
// palpite para "quanto dura uma call" — 30 no `meeting.save` e nos corpos de
// e-mail, 45 no `horariosLivres` e nos scripts, 60 na tela. Enquanto todo
// caminho mandava a duração explicitamente ninguém via; bastou um caminho
// esquecer de mandar para o closer ler no celular um horário que não era o da
// call dele.
//
// Este arquivo cobra as duas metades do conserto: o padrão é `DURACAO_CALL` em
// todo caminho que calcula fim de call, e não existe mais número solto no
// código-fonte para ser esquecido na próxima vez.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DURACAO_CALL, horariosLivres, instante } from "../lib/agenda";
import { montarEmailDaCall, montarIcs } from "../lib/email-call";
import { corpoDoLembrete } from "../lib/email-lembrete";
import { mutateState } from "../lib/commands";
import { emptyState } from "../lib/crm";
import type { Actor, Contact, Deal, Meeting, Member, State } from "../lib/crm";

const HOST = "nexo-crm.nexoborba.workers.dev";
/* Uma quarta-feira, 15:00 em Brasília. */
const INICIO = "2026-11-25T18:00:00.000Z";

function cenario() {
  const state = emptyState({ userId: "dono", displayName: "Gui", email: "g@x.com" });
  const closer: Member = { id: "caio", name: "Closer Sênior", email: "caio@example.com", role: "Closer", funcao: "Closer", active: true, allLeads: false, finance: false, export: false, projects: ["Meu projeto"] };
  const sdr: Member = { id: "kaio", name: "SDR Sênior", email: "kaio@example.com", role: "SDR", funcao: "SDR", active: true, allLeads: false, finance: false, export: false, projects: ["Meu projeto"] };
  state.members.push(closer, sdr);
  const contato: Contact = { id: "c1", project: "Meu projeto", name: "Fulano de Tal", company: "", email: "f@example.com", phone: "+5511999998888", instagram: "@fulano" };
  state.contacts.push(contato);
  const deal = { ...({} as Deal), id: "d1", contactId: "c1", project: "Meu projeto", stage: "scheduled" as const, sdrId: "kaio", closerId: "caio", product: "Mentoria AdsBorba", notes: "", value: 0 };
  state.deals.push(deal);
  /* De propósito SEM `duration`: é o caminho que ninguém exercitava. */
  const meeting = { id: "m1", title: "Call", dealId: "d1", ownerId: "caio", start: INICIO, notes: "", status: "Agendada" as const, link: "" } as Meeting;
  state.meetings.push(meeting);
  return { state, meeting, deal, contato, closer, sdr };
}

test("a call do comercial dura uma hora, e o número mora num lugar só", () => {
  assert.equal(DURACAO_CALL, 60);
});

test("o horário livre é cortado na duração da call, sem precisar pedir", () => {
  const state = emptyState({ userId: "dono", displayName: "Gui", email: "g@x.com" }) as State;
  /* Quarta-feira (dia 3), das 09:00 às 12:00: três horas. */
  state.disponibilidade = [{ id: "j1", memberId: "dono", project: "Meu projeto", dia: 3, inicio: "09:00", fim: "12:00" }];
  state.ocupacao = [];
  const agora = new Date("2026-11-25T08:00:00.000Z"); // 05:00 em Brasília, antes da janela
  const livres = horariosLivres(state, "dono", undefined, { agora, dias: 1 });
  /* Três horas de janela dão TRÊS horários de uma hora. Com o padrão antigo de
     45 minutos davam quatro, e nenhum deles batia com a grade da Agenda. */
  assert.equal(livres.length, 3);
  assert.equal(livres[0].inicio, new Date(instante("2026-11-25", "09:00")).toISOString());
  assert.equal(livres[0].fim, new Date(instante("2026-11-25", "10:00")).toISOString());
  /* E pedir a duração explicitamente dá o mesmo resultado que o padrão. */
  assert.deepEqual(horariosLivres(state, "dono", DURACAO_CALL, { agora, dias: 1 }), livres);
});

test("call marcada sem duração nasce com a duração da call", () => {
  const user = { userId: "owner", displayName: "Caio", email: "owner@example.com" };
  const actor: Actor = { id: "owner", isOwner: true, projects: ["Meu projeto"], name: "Caio", role: "Administrador", allLeads: true, finance: true, export: true };
  const comLead = mutateState(emptyState(user), { type: "lead.save", payload: { name: "Lead real", phone: "11999998888", ownerId: "owner", source: "Instagram" } }, actor, false);
  const amanha = new Date(Date.now() + 86_400_000);
  const quando = `${amanha.toISOString().slice(0, 10)}T10:00:00-03:00`;
  /* Sem `duration` no payload: é o que o CRM faz quando o caminho esquece de
     mandar, e era aqui que a call virava meia hora. */
  const depois = mutateState(comLead, { type: "meeting.save", payload: { dealId: comLead.deals[0].id, ownerId: "owner", start: quando } }, actor, false);
  assert.equal(depois.meetings.at(-1)!.duration, DURACAO_CALL);
});

test("o e-mail da call sem duração mostra a duração da call, e o .ics termina na mesma hora", () => {
  const c = cenario();
  const e = montarEmailDaCall({ ...c, tipo: "marcada", host: HOST })!;
  assert.match(e.html, new RegExp(`${DURACAO_CALL} minutos`));
  /* 15:00 mais uma hora: o e-mail diz "às 16:00", não "às 15:30". */
  assert.ok(e.texto.includes("15:00 às 16:00"), e.texto.split("\n").find((l) => l.includes("15:00")));
  const ics = montarIcs({ ...c, tipo: "marcada", host: HOST, timezone: "America/Sao_Paulo", sequencia: 0 });
  assert.match(ics, /DTSTART:20261125T180000Z/);
  assert.match(ics, /DTEND:20261125T190000Z/);
});

test("o lembrete sem duração no bilhete também cai na duração da call", () => {
  const c = corpoDoLembrete({
    meetingId: "m1", start: INICIO, duracao: 0,
    closerEmail: "caio@example.com", closerNome: "Closer Sênior",
    leadNome: "Fulano de Tal", sdrNome: "SDR Sênior",
  }, HOST);
  assert.match(c.html, new RegExp(`${DURACAO_CALL} minutos`));
  assert.match(c.texto, new RegExp(`${DURACAO_CALL} min`));
  assert.ok(c.html.includes("15:00 às 16:00"));
});

/* O guarda que impede a reincidência: nenhum arquivo de `lib/` ou `components/`
   pode voltar a chutar um número para a duração da call. Quem precisar de um
   padrão importa `DURACAO_CALL`. */
test("nenhum número solto de duração de call sobrou no código", () => {
  const suspeito = /\b(?:duration|duracao|duração)\b[^\n;]{0,40}\|\|\s*(\d+)/gi;
  const achados: string[] = [];
  for (const pasta of ["lib", "components"]) {
    const fila = [pasta];
    while (fila.length) {
      const atual = fila.pop()!;
      for (const item of readdirSync(atual, { withFileTypes: true })) {
        const caminho = join(atual, item.name);
        if (item.isDirectory()) { fila.push(caminho); continue; }
        if (!/\.tsx?$/.test(item.name)) continue;
        const texto = readFileSync(caminho, "utf8");
        for (const m of texto.matchAll(suspeito)) {
          achados.push(`${caminho}: ${m[0].trim()}`);
        }
      }
    }
  }
  assert.deepEqual(achados, [], `use DURACAO_CALL em vez do número:\n${achados.join("\n")}`);
});
