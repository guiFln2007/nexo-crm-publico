// O botão No-show: o lead não apareceu na call.
//
// O que este arquivo cobra, e por que cada coisa:
//
//   - a call NÃO é apagada: ela fica `No-show` e continua no histórico. Apagar
//     seria perder o registro de que o horário foi reservado e queimado;
//   - o horário do closer volta a ficar LIVRE quando a call era futura, porque
//     a ocupação só olha `status === 'Agendada'`. É o mesmo mecanismo da call
//     cancelada, e não um caminho novo;
//   - o lead vai para a COLUNA No-show, que ele ganhou em 09/12;
//   - quem pode é o closer da call, o SDR do lead e a gestão;
//   - o desfazer REPÕE o estado anterior e vence em 10 minutos;
//   - no-show não conta como call feita nem como perda — tem a coluna dele, e
//     a taxa sai sobre as calls recebidas (closer) e marcadas (SDR).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mutateState} from '../lib/commands';
import {COLUNAS_PIPELINE, STAGES, colunaDe, emptyState, visibleState, type Actor, type Deal, type Member, type State} from '../lib/crm';
import {migrarNoShowParaColuna, upgradeState} from '../lib/operations';
import {JANELA_DESFAZER_MS, avisoDoNoShow, desde, horaDaCall, origemDoContato, podeDesfazer, podeMarcarNoShow, ultimoContato, urgencia} from '../lib/no-show';
import {noShowQueEntrou} from '../lib/avisar-no-show';
import {calcularDesempenho} from '../lib/desempenho';
import {DURACAO_CALL} from '../lib/agenda';

const OPERACAO = 'Meu projeto';
const AMANHA = new Date(Date.now() + 86_400_000).toISOString();
const ONTEM = new Date(Date.now() - 86_400_000).toISOString();

const membro = (id: string, nome: string, funcao: 'SDR' | 'Closer'): Member => ({
  id, name: nome, email: `${id}@equipe.test`, role: funcao, funcao, active: true,
  allLeads: false, finance: false, export: false, projects: [OPERACAO],
});

const ator = (id: string, nome: string, extra: Partial<Actor> = {}): Actor => ({
  isOwner: false, projects: [OPERACAO], id, name: nome, role: 'Closer',
  allLeads: false, finance: false, export: false, ...extra,
});

/** Um lead com call agendada, pronto para o no-show. */
function comCallAgendada(inicio = AMANHA, marcadaEm = ONTEM) {
  let s = emptyState({userId: 'dono', displayName: 'Gui', email: 'gui@x.test'});
  s.projects = [OPERACAO];
  s.members.push(membro('caio', 'Closer Sênior', 'Closer'), membro('kaio', 'SDR Sênior', 'SDR'));
  s.contacts.push({id: 'c1', project: OPERACAO, name: 'Matheus Silva', company: '', email: 'm@x.test', phone: '11988776655', instagram: '@m'});
  const deal = {
    ...({} as Deal), id: 'd1', contactId: 'c1', project: OPERACAO, stage: 'scheduled' as const,
    source: 'WhatsApp' as const, product: '', campaign: '', ownerId: 'kaio', sdrId: 'kaio', closerId: 'caio',
    value: 0, tags: [], notes: '', createdAt: ONTEM, updatedAt: ONTEM, history: [], attachments: [], fields: {},
  };
  s.deals.push(deal);
  s.meetings.push({
    id: 'm1', createdAt: marcadaEm, title: 'Call de diagnóstico', dealId: 'd1', ownerId: 'caio',
    start: inicio, duration: DURACAO_CALL, notes: '', status: 'Agendada', link: '',
  });
  return s;
}

const marcar = (s: State, quem: Actor) =>
  mutateState(s, {type: 'call.noshow', payload: {dealId: 'd1'}}, quem);

test('o no-show deixa a call No-show, sem apagá-la', () => {
  const depois = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  assert.equal(depois.meetings.length, 1, 'a call continua existindo');
  assert.equal(depois.meetings[0].status, 'No-show');
  assert.equal(depois.meetings[0].start, AMANHA, 'o horário em que ela era para acontecer fica registrado');
});

test('o lead sai de Call agendada e vai para a coluna No-show', () => {
  const depois = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  assert.equal(depois.deals[0].stage, 'noShow');
});

test('o registro guarda quem marcou, quando, e a etapa de onde o lead saiu', () => {
  const depois = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  const r = depois.deals[0].noShow!;
  assert.equal(r.porId, 'caio');
  assert.equal(r.porNome, 'Closer Sênior');
  assert.equal(r.meetingId, 'm1');
  assert.equal(r.inicioDaCall, AMANHA);
  assert.equal(r.stageAntes, 'scheduled', 'é isto que o desfazer repõe');
  assert.ok(Date.parse(r.em) > 0);
});

test('o histórico do lead diz quem marcou e a que horas era a call', () => {
  const depois = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  const linha = depois.deals[0].history[0];
  assert.match(linha.text, /No-show na call das \d{2}:\d{2}/);
  assert.match(linha.text, /não apareceu/);
  assert.match(linha.text, /Marcado por Closer Sênior/);
});

test('o horário do closer volta a ficar LIVRE quando a call era futura', () => {
  // A ocupação da agenda só conta `Agendada`: é por isso que não existe passo
  // nenhum "liberar o horário" no comando.
  const antes = comCallAgendada();
  const dono = ator('dono', 'Gui', {isOwner: true});
  const ocupadoAntes = (visibleState(antes, dono) as unknown as {ocupacao: unknown[]}).ocupacao;
  assert.equal(ocupadoAntes.length, 1, 'com a call agendada, o horário está ocupado');

  const depois = marcar(antes, ator('caio', 'Closer Sênior'));
  const ocupadoDepois = (visibleState(depois, dono) as unknown as {ocupacao: unknown[]}).ocupacao;
  assert.equal(ocupadoDepois.length, 0, 'depois do no-show o SDR pode marcar outra pessoa naquele horário');
});

test('call que já passou também aceita no-show, e aí não há horário a liberar', () => {
  const depois = marcar(comCallAgendada(ONTEM), ator('caio', 'Closer Sênior'));
  assert.equal(depois.meetings[0].status, 'No-show');
  assert.equal(depois.deals[0].stage, 'noShow');
});

test('o SDR do lead e a gestão também podem marcar; um estranho não', () => {
  const s = comCallAgendada();
  const call = s.meetings[0], deal = s.deals[0];
  assert.ok(podeMarcarNoShow(deal, call, ator('caio', 'Caio')), 'o closer da call');
  assert.ok(podeMarcarNoShow(deal, call, ator('kaio', 'Kaio')), 'o SDR do lead');
  assert.ok(podeMarcarNoShow(deal, call, ator('x', 'Dona', {isOwner: true})), 'o dono');
  assert.ok(podeMarcarNoShow(deal, call, ator('y', 'Admin', {role: 'Administrador'})), 'quem administra');
  assert.ok(!podeMarcarNoShow(deal, call, ator('z', 'Outro closer')), 'um closer que não é da call, não');
});

test('sem call agendada não há no-show', () => {
  const s = comCallAgendada();
  s.meetings[0].status = 'Realizada';
  assert.throws(() => marcar(s, ator('caio', 'Closer Sênior')), /call agendada/i);
});

test('não dá para marcar no-show duas vezes', () => {
  const uma = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  assert.throws(() => marcar(uma, ator('caio', 'Closer Sênior')), /já está marcado/i);
});

test('desfazer repõe a call e a etapa de antes', () => {
  const comNoShow = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  const voltou = mutateState(comNoShow, {type: 'call.noshow.desfazer', payload: {dealId: 'd1'}}, ator('caio', 'Closer Sênior'));
  assert.equal(voltou.meetings[0].status, 'Agendada');
  assert.equal(voltou.deals[0].stage, 'scheduled');
  assert.equal(voltou.deals[0].noShow, undefined);
  assert.match(voltou.deals[0].history[0].text, /No-show desfeito por Closer Sênior/);
});

test('a janela de desfazer é de 10 minutos', () => {
  const agora = Date.now();
  const registro = {em: new Date(agora).toISOString(), porId: 'caio', porNome: 'Caio', meetingId: 'm1', inicioDaCall: AMANHA, stageAntes: 'scheduled' as const};
  assert.ok(podeDesfazer(registro, agora), 'na hora, dá');
  assert.ok(podeDesfazer(registro, agora + JANELA_DESFAZER_MS - 1_000), 'faltando um segundo, ainda dá');
  assert.ok(!podeDesfazer(registro, agora + JANELA_DESFAZER_MS + 1_000), 'passou, não dá mais');
  assert.equal(JANELA_DESFAZER_MS, 10 * 60 * 1000);
});

test('passada a janela, o comando de desfazer é recusado', () => {
  const comNoShow = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  comNoShow.deals[0].noShow!.em = new Date(Date.now() - JANELA_DESFAZER_MS - 60_000).toISOString();
  assert.throws(
    () => mutateState(comNoShow, {type: 'call.noshow.desfazer', payload: {dealId: 'd1'}}, ator('caio', 'Closer Sênior')),
    /janela para desfazer/i,
  );
});

test('o aviso do SDR diz o nome, a hora e o que fazer — e não leva emoji', () => {
  const aviso = avisoDoNoShow('Matheus Silva', '2026-12-09T17:00:00.000Z');
  assert.equal(aviso.titulo, 'No-show');
  assert.equal(aviso.texto, 'No-show: Matheus Silva não apareceu na call das 14:00. Remarque.');
  assert.ok(!/\p{Extended_Pictographic}/u.test(aviso.texto + aviso.titulo), 'sem emoji');
});

test('a hora do aviso é a do fuso da operação, não UTC', () => {
  // 17:00Z é 14:00 em São Paulo. O Worker roda em UTC, e um push com a hora
  // errada é a pior forma de errar num aviso que pede ação.
  assert.equal(horaDaCall('2026-12-09T17:00:00.000Z'), '14:00');
});

test('o aviso vai para o SDR, e o comparador acha o lead que acabou de ser marcado', () => {
  const antes = comCallAgendada();
  const depois = marcar(antes, ator('caio', 'Closer Sênior'));
  assert.equal(noShowQueEntrou(antes, depois)?.id, 'd1');
  assert.equal(noShowQueEntrou(depois, depois), null, 'sem mudança, ninguém a avisar');
});

test('no-show não conta como call feita nem como perda', () => {
  const depois = marcar(comCallAgendada(ONTEM), ator('caio', 'Closer Sênior'));
  const d = depois.deals[0];
  assert.notEqual(d.stage, 'callDone');
  assert.notEqual(d.stage, 'lost');
  assert.equal(d.lossReason ?? '', '', 'não inventa motivo de perda');
  assert.equal(depois.feedback.length, 0, 'não gera feedback: o lead não foi atendido');
});

/* OS TESTES DE MÉTRICA USAM DATA FIXA.
   A primeira versão montava a call com "agora + 3 horas" e a janela com o dia
   de hoje: rodando perto da meia-noite UTC a call caía no dia seguinte, a
   linha do closer não era criada e o teste quebrava sem nada ter mudado no
   código. `calcularDesempenho` recebe o relógio de fora exatamente para isto. */
const DIA = '2026-12-09';
const MEIO_DIA = Date.parse(`${DIA}T12:00:00.000Z`);
const CALL_DO_DIA = `${DIA}T15:00:00.000Z`;

/** O desempenho daquele dia, com o relógio parado ao meio-dia. */
const naJanela = (s: State, de = DIA, ate = DIA, agora = MEIO_DIA) =>
  calcularDesempenho(s, [], {de, ate, operacao: OPERACAO}, undefined, agora);

test('o Desempenho conta o no-show e a taxa, por closer e por SDR', () => {
  const depois = marcar(comCallAgendada(CALL_DO_DIA, `${DIA}T09:00:00.000Z`), ator('caio', 'Closer Sênior'));
  const r = naJanela(depois);

  const closer = r.closers.find((c) => c.id === 'caio')!;
  assert.equal(closer.callsRecebidas, 1);
  assert.equal(closer.callsFeitas, 0);
  assert.equal(closer.noShow, 1);
  assert.equal(closer.taxaNoShow, 100);

  const sdr = r.sdrs.find((x) => x.id === 'kaio')!;
  assert.equal(sdr.callsMarcadas, 1);
  assert.equal(sdr.noShow, 1);
  assert.equal(sdr.taxaNoShow, 100);
  assert.equal(sdr.callsFeitas, 0, 'no-show não é call feita');
});

test('call FUTURA não é no-show — era o defeito da conta por subtração', () => {
  // `callsRecebidas - callsFeitas` dizia que o closer com a agenda cheia da
  // semana que vem tinha a semana cheia de no-shows. A call das 15:00 ainda
  // vai acontecer às 12:00 do relógio deste teste.
  const s = comCallAgendada(CALL_DO_DIA, `${DIA}T09:00:00.000Z`);
  const closer = naJanela(s).closers.find((c) => c.id === 'caio')!;
  assert.equal(closer.callsRecebidas, 1);
  assert.equal(closer.noShow, 0, 'ninguém marcou, e a call ainda vai acontecer');
  assert.equal(closer.taxaNoShow, 0);
});

test('desfazer tira o no-show da contagem', () => {
  const comNoShow = marcar(comCallAgendada(CALL_DO_DIA, `${DIA}T09:00:00.000Z`), ator('caio', 'Closer Sênior'));
  const voltou = mutateState(comNoShow, {type: 'call.noshow.desfazer', payload: {dealId: 'd1'}}, ator('caio', 'Closer Sênior'));
  const r = naJanela(voltou);
  assert.equal(r.closers.find((c) => c.id === 'caio')!.noShow, 0);
  assert.equal(r.sdrs.find((x) => x.id === 'kaio')!.noShow, 0);
});

test('a taxa do SDR conta na janela da call MARCADA, não na do no-show', () => {
  /* A pergunta que a taxa do SDR responde é "de cada dez calls que eu marquei,
     quantas o lead furou". Se o numerador fosse contado na semana do no-show e
     o denominador na semana do agendamento, os dois falariam de semanas
     diferentes e a porcentagem não queria dizer nada. Então a call marcada na
     véspera e furada hoje conta na VÉSPERA, junto do agendamento que a
     originou. */
  const vespera = '2026-12-08';
  const depois = marcar(comCallAgendada(CALL_DO_DIA, `${vespera}T10:00:00.000Z`), ator('caio', 'Closer Sênior'));

  assert.equal(naJanela(depois).sdrs.find((x) => x.id === 'kaio'), undefined,
    'a call foi marcada na véspera: não entra na janela de um dia só');

  const sdr = naJanela(depois, vespera, DIA).sdrs.find((x) => x.id === 'kaio')!;
  assert.equal(sdr.callsMarcadas, 1);
  assert.equal(sdr.noShow, 1, 'na janela que contém o agendamento, a falta aparece');
  assert.equal(sdr.taxaNoShow, 100);
});

// ===========================================================================
// A COLUNA No-show (09/12)
// ===========================================================================

test('No-show é coluna do quadro, logo depois de Call agendada', () => {
  const ordem = [...COLUNAS_PIPELINE];
  assert.equal(ordem[ordem.indexOf('scheduled') + 1], 'noShow', 'ela vem logo depois da call agendada');
  assert.equal(colunaDe('noShow'), 'noShow', 'não cai dentro de outra coluna');
  const etapa = STAGES.find((s) => s.id === 'noShow')!;
  assert.equal(etapa.name, 'No-show');
  assert.ok(!/\p{Extended_Pictographic}/u.test(etapa.name + etapa.short), 'sem emoji');
});

test('o closer enxerga a coluna No-show', () => {
  // Sem isto o lead sumiria da tela de quem acabou de marcar.
  const s = comCallAgendada();
  const depois = marcar(s, ator('caio', 'Closer Sênior'));
  const visto = visibleState(depois, ator('caio', 'Closer Sênior'));
  assert.equal(visto.deals.length, 1, 'o closer continua vendo o lead que ele marcou');
  assert.equal(visto.deals[0].stage, 'noShow');
});

test('ARRASTAR para No-show faz o mesmo que o botão', () => {
  /* Duas portas para o mesmo fato não podem deixar estados diferentes: se o
     arrasto só trocasse a coluna, o lead ficaria em No-show com a call ainda
     Agendada e o horário do closer ocupado. */
  const s = comCallAgendada();
  const depois = mutateState(s, {type: 'lead.move', payload: {dealId: 'd1', stage: 'noShow'}}, ator('caio', 'Closer Sênior'));
  assert.equal(depois.deals[0].stage, 'noShow');
  assert.equal(depois.meetings[0].status, 'No-show', 'a call foi marcada, como no botão');
  assert.equal(depois.deals[0].noShow?.porId, 'caio', 'com registro de quem fez');
  /* `history[0]` e a linha "Movido de ... para ...", que o proprio `lead.move`
     grava depois. A do no-show fica logo abaixo dela. */
  assert.ok(depois.deals[0].history.some((h) => /No-show na call das/.test(h.text)), 'o historico registra a call furada');
});

test('arrastar SEM call agendada só muda a etapa', () => {
  const s = comCallAgendada();
  s.meetings[0].status = 'Cancelada';
  s.deals[0].stage = 'conversation';
  /* Pelo DONO: o closer nao enxerga lead em "Em conversa" (ETAPAS_DO_CLOSER),
     entao quem faria este arrasto e o SDR ou quem administra. */
  const depois = mutateState(s, {type: 'lead.move', payload: {dealId: 'd1', stage: 'noShow'}}, ator('dono', 'Gui', {isOwner: true}));
  assert.equal(depois.deals[0].stage, 'noShow');
  assert.equal(depois.deals[0].noShow, undefined, 'não há call para marcar, então não há registro');
  assert.equal(depois.meetings[0].status, 'Cancelada', 'a call cancelada não é mexida');
});

test('SAIR do No-show limpa o registro, e a call continua No-show no histórico', () => {
  const comNoShow = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  for (const destino of ['followup', 'conversation'] as const) {
    const depois = mutateState(comNoShow, {type: 'lead.move', payload: {dealId: 'd1', stage: destino}}, ator('caio', 'Closer Sênior'));
    assert.equal(depois.deals[0].stage, destino);
    assert.equal(depois.deals[0].noShow, undefined, `${destino}: a etiqueta e o desfazer saem junto`);
    assert.equal(depois.meetings[0].status, 'No-show', `${destino}: a call não deixa de ter acontecido`);
  }
});

test('REMARCAR devolve o lead para Call agendada e fecha o no-show', () => {
  const comNoShow = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  const nova = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const depois = mutateState(comNoShow, {
    type: 'meeting.save',
    payload: {dealId: 'd1', ownerId: 'caio', start: nova, duration: DURACAO_CALL, title: 'Call remarcada'},
  }, ator('caio', 'Closer Sênior'));
  assert.equal(depois.deals[0].stage, 'scheduled', 'volta para Call agendada');
  assert.equal(depois.deals[0].noShow, undefined, 'o registro sai: desfazer devolveria uma call substituída');
  const antiga = depois.meetings.find((m) => m.id === 'm1')!;
  assert.equal(antiga.status, 'No-show', 'a call furada continua no histórico');
  assert.equal(depois.meetings.length, 2, 'e a nova entra ao lado dela');
});

test('a MIGRAÇÃO leva para a coluna quem estava em Marcando call com registro', () => {
  /* O estado como a versão 2 deixava: `booking` com `deal.noShow`. É o caso
     do Fellype Souza na cópia de produção, marcado em 09/12. */
  const s = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  s.deals[0].stage = 'booking';
  s.schemaVersion = 2;
  const movidos = migrarNoShowParaColuna(s);
  assert.equal(movidos, 1);
  assert.equal(s.deals[0].stage, 'noShow');
});

test('a migração NÃO arrasta quem alguém moveu de propósito', () => {
  // Lead com registro de no-show que foi para follow-up fica onde está: a
  // intenção de quem mexeu vale mais que a arrumação.
  const s = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  s.deals[0].stage = 'followup';
  s.schemaVersion = 2;
  assert.equal(migrarNoShowParaColuna(s), 0);
  assert.equal(s.deals[0].stage, 'followup');
});

test('a migração roda uma vez só', () => {
  const s = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  s.deals[0].stage = 'booking';
  s.schemaVersion = 3;
  assert.equal(migrarNoShowParaColuna(s), 0, 'documento já na versão 3 não é tocado');
  assert.equal(s.deals[0].stage, 'booking');
});

test('upgradeState migra sozinho, que é como isso chega em produção', () => {
  const s = marcar(comCallAgendada(), ator('caio', 'Closer Sênior'));
  s.deals[0].stage = 'booking';
  s.schemaVersion = 2;
  const depois = upgradeState(s, s.ownerId);
  assert.equal(depois.deals[0].stage, 'noShow', 'a primeira leitura depois do deploy já corrige');
  // A versao sobe a cada migracao nova do documento; o que este teste cobra
  // e que a do no-show JA RODOU, e nao o numero em si.
  assert.ok((depois.schemaVersion ?? 0) >= 3);
});

test('a coluna No-show tem descrição, inclusive em projeto que já existia', () => {
  const s = comCallAgendada();
  // Um projeto antigo, com as notas da versão 2 (sem a etapa nova).
  s.projectDetails[OPERACAO] = {description: 'x', stageNotes: {scheduled: {description: 'a', exit: 'b'}}};
  const depois = upgradeState(s, s.ownerId);
  const nota = depois.projectDetails[OPERACAO].stageNotes.noShow;
  assert.ok(nota?.description, 'sem isto a coluna aparece sem a linha que explica o que fazer');
  assert.match(nota.description, /não apareceu/i);
});

// ===========================================================================
// O CONTADOR DE CONTATO no card da coluna (09/12)
// ===========================================================================

const msg = (at: string, direction: 'in' | 'out' | 'note' = 'in', status = 'received') =>
  ({dealId: 'd1', at, direction, status});

test('o contador conta da ULTIMA mensagem trocada com o lead', () => {
  const d = {id: 'd1'};
  const c = ultimoContato(d, [msg('2026-12-08T10:00:00.000Z'), msg('2026-12-09T08:00:00.000Z', 'out', 'sent')]);
  assert.equal(c?.em, '2026-12-09T08:00:00.000Z', 'a mais recente, venha de quem vier');
  assert.equal(c?.fonte, 'mensagem');
});

test('nota interna e rascunho NAO contam como contato', () => {
  /* Seria a forma mais facil de zerar o contador sem ter feito nada: escrever
     um bilhete para si mesmo nao e falar com o lead. */
  const d = {id: 'd1', noShow: {em: 'x', porId: 'c', porNome: 'C', meetingId: 'm1', inicioDaCall: '2026-12-08T13:00:00.000Z', stageAntes: 'scheduled' as const}};
  const so = ultimoContato(d, [msg('2026-12-09T09:00:00.000Z', 'note', 'note'), msg('2026-12-09T09:30:00.000Z', 'out', 'draft')]);
  assert.equal(so?.fonte, 'call', 'sobra a call que ele faltou');
  assert.equal(so?.em, '2026-12-08T13:00:00.000Z');
});

test('sem mensagem nenhuma, conta desde a call que ele faltou', () => {
  const d = {id: 'd1', noShow: {em: 'x', porId: 'c', porNome: 'C', meetingId: 'm1', inicioDaCall: '2026-12-08T13:00:00.000Z', stageAntes: 'scheduled' as const}};
  const c = ultimoContato(d, []);
  assert.equal(c?.fonte, 'call');
  assert.match(origemDoContato(c!), /call que ele faltou/i);
});

test('sem mensagem e sem no-show, nao ha o que contar', () => {
  assert.equal(ultimoContato({id: 'd1'}, []), null);
});

test('mensagem de OUTRO lead nao conta', () => {
  const c = ultimoContato({id: 'd1'}, [{dealId: 'd2', at: '2026-12-09T10:00:00.000Z', direction: 'in', status: 'received'}]);
  assert.equal(c, null);
});

test('o formato e curto: duas casas, no maximo', () => {
  const base = Date.parse('2026-12-09T12:00:00.000Z');
  const ha = (ms: number) => desde(new Date(base - ms).toISOString(), base);
  assert.equal(ha(30_000), 'agora', 'menos de um minuto');
  assert.equal(ha(12 * 60_000), 'há 12min');
  assert.equal(ha(60 * 60_000), 'há 1h', 'hora cheia nao mostra "0min"');
  assert.equal(ha((2 * 60 + 15) * 60_000), 'há 2h 15min');
  assert.equal(ha(24 * 3_600_000), 'há 1d');
  assert.equal(ha((3 * 24 + 4) * 3_600_000), 'há 3d 4h', 'passou de um dia, o minuto sai');
  assert.equal(ha(-5_000), 'agora', 'horario no futuro nao vira numero negativo');
});

test('as cores de urgencia: verde ate 2h, amarelo ate 24h, vermelho depois', () => {
  const base = Date.parse('2026-12-09T12:00:00.000Z');
  const em = (ms: number) => urgencia(new Date(base - ms).toISOString(), base);
  assert.equal(em(0), 'ok');
  assert.equal(em(119 * 60_000), 'ok', 'uma hora e 59 ainda e verde');
  assert.equal(em(2 * 3_600_000), 'atencao', 'nas 2h vira amarelo');
  assert.equal(em(23 * 3_600_000), 'atencao');
  assert.equal(em(24 * 3_600_000), 'tarde', 'nas 24h vira vermelho');
  assert.equal(em(10 * 24 * 3_600_000), 'tarde');
});

test('o tooltip diz de onde o horario veio, com a hora no fuso da operacao', () => {
  const daMensagem = origemDoContato({em: '2026-12-09T17:00:00.000Z', fonte: 'mensagem'});
  assert.match(daMensagem, /Última mensagem/i);
  assert.match(daMensagem, /14:00/, 'fuso de Sao Paulo, nao UTC');
  const daCall = origemDoContato({em: '2026-12-09T17:00:00.000Z', fonte: 'call'});
  assert.match(daCall, /Não há mensagem registrada/i);
  for (const t of [daMensagem, daCall]) {
    assert.ok(!/\p{Extended_Pictographic}/u.test(t), 'sem emoji');
  }
});
