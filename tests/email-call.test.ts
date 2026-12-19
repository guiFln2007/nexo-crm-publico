import test from 'node:test';
import assert from 'node:assert/strict';
import {montarEmailDaCall, montarIcs} from '../lib/email-call';
import {callQueMudou, pecasDaCall} from '../lib/avisar-call';
import {emptyState} from '../lib/crm';
import type {Contact, Deal, Meeting, Member, State} from '../lib/crm';

const HOST = 'nexo-crm.nexoborba.workers.dev';

function cenario(): {state: State; meeting: Meeting; deal: Deal; contato: Contact; closer: Member; sdr: Member} {
 const state = emptyState({userId: 'dono', displayName: 'Gui', email: 'g@x.com'});
 const closer: Member = {id: 'caio', name: 'Closer Sênior', email: 'caio@example.com', role: 'Closer', funcao: 'Closer', active: true, allLeads: false, finance: false, export: false, projects: ['Meu projeto']};
 const sdr: Member = {id: 'kaio', name: 'SDR Sênior', email: 'kaio@example.com', role: 'SDR', funcao: 'SDR', active: true, allLeads: false, finance: false, export: false, projects: ['Meu projeto']};
 state.members.push(closer, sdr);
 const contato: Contact = {id: 'c1', project: 'Meu projeto', name: 'Fulano de Tal', company: '', email: 'f@example.com', phone: '+5511999998888', instagram: '@fulano'};
 state.contacts.push(contato);
 const deal = {...({} as Deal), id: 'd1', contactId: 'c1', project: 'Meu projeto', stage: 'scheduled' as const, sdrId: 'kaio', closerId: 'caio', product: 'Mentoria AdsBorba', notes: 'Quer escalar para 100k', value: 0};
 state.deals.push(deal);
 const meeting: Meeting = {id: 'm1', title: 'Call', dealId: 'd1', ownerId: 'caio', start: '2026-11-25T18:00:00.000Z', duration: 45, notes: 'Entender o momento do negócio', status: 'Agendada', link: 'https://meet.example.com/abc'};
 state.meetings.push(meeting);
 return {state, meeting, deal, contato, closer, sdr};
}

test('o assunto diz o que é, de quem e quando', () => {
 const c = cenario();
 const e = montarEmailDaCall({...c, tipo: 'marcada', host: HOST})!;
 // 18:00 UTC é 15:00 em Brasília.
 assert.equal(e.assunto, 'Call marcada: Fulano de Tal · qua 25/11 às 15:00');
 assert.equal(e.paraEmail, 'caio@example.com');
});

test('o corpo leva o que o closer precisa antes de entrar na call', () => {
 const c = cenario();
 const e = montarEmailDaCall({...c, tipo: 'marcada', host: HOST})!;
 for (const pedaco of ['Fulano de Tal', '+5511999998888', '@fulano', 'Mentoria AdsBorba',
  'Entender o momento do negócio', 'Quer escalar para 100k', 'SDR Sênior', '45 minutos', 'meet.example.com']) {
  assert.ok(e.html.includes(pedaco), `faltou no html: ${pedaco}`);
  assert.ok(e.texto.includes(pedaco), `faltou no texto: ${pedaco}`);
 }
 assert.ok(e.html.includes(`https://${HOST}/?lead=d1`), 'o botão abre o card do lead');
 assert.ok(e.html.includes('wa.me/5511999998888'), 'o atalho do WhatsApp');
 assert.ok(e.html.includes('instagram.com/fulano'), 'o Instagram clicável');
 assert.ok(e.html.includes('25 de novembro'), 'a data por extenso na faixa');
});

test('sem e-mail no cadastro do closer não há o que mandar', () => {
 const c = cenario();
 assert.equal(montarEmailDaCall({...c, closer: {...c.closer, email: ''}, tipo: 'marcada', host: HOST}), null);
});

test('o anexo é um convite de calendário válido, com lembrete', () => {
 const c = cenario();
 const ics = montarIcs({...c, tipo: 'marcada', host: HOST, timezone: 'America/Sao_Paulo', sequencia: 0});
 assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
 assert.ok(ics.includes('METHOD:REQUEST'));
 assert.ok(ics.includes('UID:call-m1@nexo-crm'), 'o UID amarra o convite à reunião');
 assert.ok(ics.includes('DTSTART:20261125T180000Z'));
 assert.ok(ics.includes('DTEND:20261125T184500Z'), '45 minutos depois');
 assert.ok(ics.includes('TRIGGER:-PT30M'), 'lembrete 30 minutos antes, igual ao do CRM');
 assert.ok(ics.includes('STATUS:CONFIRMED'));
 assert.ok(ics.endsWith('END:VCALENDAR'));
 // As linhas do iCalendar são separadas por CRLF; só \n alguns clientes recusam.
 assert.ok(ics.includes('\r\n'));
});

test('cancelar manda CANCEL com o mesmo UID, para o evento sumir do calendário', () => {
 const c = cenario();
 const ics = montarIcs({...c, tipo: 'cancelada', host: HOST, timezone: 'America/Sao_Paulo', sequencia: 2});
 assert.ok(ics.includes('METHOD:CANCEL'));
 assert.ok(ics.includes('STATUS:CANCELLED'));
 assert.ok(ics.includes('UID:call-m1@nexo-crm'), 'mesmo UID da marcação');
 assert.equal(ics.includes('BEGIN:VALARM'), false, 'call cancelada não lembra ninguém de nada');
});

test('vírgula e quebra de linha não quebram o arquivo do calendário', () => {
 const c = cenario();
 c.meeting.notes = 'Ver preço, prazo;\ndepois a proposta';
 const ics = montarIcs({...c, tipo: 'marcada', host: HOST, timezone: 'America/Sao_Paulo', sequencia: 0});
 assert.ok(ics.includes('Ver preço\\, prazo\\;\\ndepois a proposta'));
});

// --- o que dispara o aviso ---------------------------------------------------
test('marcar, remarcar e cancelar são reconhecidos; o resto não avisa ninguém', () => {
 const antes = cenario().state;
 const semReuniao = {...antes, meetings: []};
 assert.deepEqual(callQueMudou(semReuniao, antes), {meetingId: 'm1', tipo: 'marcada'});

 const remarcada = {...antes, meetings: [{...antes.meetings[0], start: '2026-11-26T18:00:00.000Z'}]};
 assert.deepEqual(callQueMudou(antes, remarcada), {meetingId: 'm1', tipo: 'remarcada'});

 const trocouCloser = {...antes, meetings: [{...antes.meetings[0], ownerId: 'outro'}]};
 assert.deepEqual(callQueMudou(antes, trocouCloser), {meetingId: 'm1', tipo: 'remarcada'}, 'trocar o closer é remarcar para ele');

 const cancelada = {...antes, meetings: [{...antes.meetings[0], status: 'Cancelada' as const}]};
 assert.deepEqual(callQueMudou(antes, cancelada), {meetingId: 'm1', tipo: 'cancelada'});

 // Mexer na anotação do lead não é assunto de calendário.
 const soNota = {...antes, deals: [{...antes.deals[0], notes: 'outra coisa'}]};
 assert.equal(callQueMudou(antes, soNota), null);
 assert.equal(callQueMudou(antes, antes), null);
});

test('reunião sem lead, contato ou closer no documento não vira aviso pela metade', () => {
 const c = cenario();
 assert.ok(pecasDaCall(c.state, 'm1'));
 assert.equal(pecasDaCall(c.state, 'inexistente'), null);
 assert.equal(pecasDaCall({...c.state, members: []}, 'm1'), null, 'sem o closer não há para quem mandar');
 assert.equal(pecasDaCall({...c.state, contacts: []}, 'm1'), null);
});
