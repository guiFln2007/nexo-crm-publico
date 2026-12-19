// A agenda que o closer recebe ao nascer: 24 horas, sete dias.
//
// A decisão de 08/12 é que o SDR possa marcar em qualquer horário desde o
// primeiro dia — madrugada e fim de semana inclusive — e que o closer feche o
// que não quiser. Antes o closer entrava com a grade vazia e ninguém
// conseguia marcar nada até ele abrir horário, sem erro em tela nenhuma.
//
// O que este arquivo cobra:
//
//   - a semente são SETE REGRAS SEMANAIS, e não trinta dias de exceções: uma
//     regra não tem prazo, então não há janela para renovar nem cron para
//     rodar — e um cron que reaplicasse a semente apagaria, toda semana, o
//     horário que o closer tivesse fechado;
//   - 24/7 rende call de hora em hora nas 24 horas, inclusive 00:00 e 23:00;
//   - semear NÃO TOCA em quem já tem grade montada. O fora da faixa não é
//     dado, é ausência: sobrescrever apagaria a escolha de quem recortou o
//     almoço sem deixar rastro de que havia uma.
import test from 'node:test';
import assert from 'node:assert/strict';
import {AGENDA_ABERTA, semNenhumHorario} from '../lib/agenda-padrao';
import {HORA_VALIDA, HORA_FIM_VALIDA, blocosDoDia, horariosQueCabem, janelasDoDia, unir} from '../lib/agenda-regras';
import {DURACAO_CALL} from '../lib/agenda';

const regrasAbertas = (memberId: string) =>
  AGENDA_ABERTA.map((r, i) => ({id: `r${i}`, memberId, dia: r.dia, inicio: r.inicio, fim: r.fim}));

const instante = (data: string, hora: string) =>
  Date.parse(`${data}T${hora === '24:00' ? '23:59' : hora}:00.000Z`);

test('a semente são sete regras semanais, uma por dia', () => {
  assert.equal(AGENDA_ABERTA.length, 7);
  assert.deepEqual(AGENDA_ABERTA.map(r => r.dia), [0, 1, 2, 3, 4, 5, 6], 'domingo a sábado, sem faltar nenhum');
  for (const r of AGENDA_ABERTA) {
    assert.equal(r.inicio, '00:00');
    assert.equal(r.fim, '24:00');
  }
});

test('o 24:00 passa pela validação de FIM, e não pela de hora do relógio', () => {
  // Sem a segunda forma, `unir` descarta a faixa em silêncio e o último bloco
  // do dia (23:30) desaparece sem erro.
  assert.ok(HORA_FIM_VALIDA.test('24:00'));
  assert.ok(!HORA_VALIDA.test('24:00'));
  assert.deepEqual(unir([{inicio: '00:00', fim: '24:00'}]), [{inicio: '00:00', fim: '24:00'}]);
});

test('o dia inteiro é UMA janela, de 00:00 a 24:00', () => {
  for (let dia = 0; dia <= 6; dia += 1) {
    const janelas = janelasDoDia({diaDaSemana: dia, data: '2026-12-13', regras: regrasAbertas('caio'), excecoes: []});
    assert.deepEqual(janelas, [{inicio: '00:00', fim: '24:00'}], `dia ${dia}`);
  }
});

test('o SDR recebe 24 horários de uma hora, da madrugada ao fim da noite', () => {
  const data = '2026-12-13';   // um sábado
  const livres = horariosQueCabem({
    data,
    porMembro: [{memberId: 'caio', janelas: janelasDoDia({diaDaSemana: 6, data, regras: regrasAbertas('caio'), excecoes: []})}],
    ocupacao: [], duracao: DURACAO_CALL, instante,
    agora: Date.parse('2026-12-12T00:00:00.000Z'),   // o dia todo está no futuro
  });
  assert.equal(livres.length, 24, 'uma call de hora em hora nas 24 horas');
  assert.equal(livres[0].hora, '00:00', 'a madrugada entra');
  assert.equal(livres.at(-1)!.hora, '23:00', 'e a última cabe inteira antes das 24:00');
});

test('fim de semana e madrugada deixam de ser exceção', () => {
  // 13/12/2026 é sábado e 14/12 é domingo: os dois dias que a grade comercial
  // de antes não cobria em nenhum closer, menos o sábado do Mateus.
  for (const [data, diaDaSemana] of [['2026-12-13', 6], ['2026-12-14', 0]] as const) {
    const {blocos} = blocosDoDia({
      data, diaDaSemana, regras: regrasAbertas('caio'), excecoes: [], ocupacao: [],
      instante, agora: Date.parse('2026-12-12T00:00:00.000Z'), duracao: DURACAO_CALL,
    });
    /* O ÚNICO bloco fora é o 23:30, e não por falta de janela: a grade anda de
       meia em meia hora e uma call de 60 min não cabe entre 23:30 e 24:00. O
       último horário que o SDR recebe é o das 23:00. */
    const fora = blocos.filter(b => b.estado === 'fora').map(b => b.hora);
    assert.deepEqual(fora, ['23:30'], `${data}: só o 23:30 fica fora, porque a call não cabe nele`);
    assert.equal(blocos.find(b => b.hora === '03:00')!.estado, 'livre', `${data}: a madrugada está livre`);
    assert.equal(blocos.find(b => b.hora === '23:00')!.estado, 'livre', `${data}: a última call do dia cabe`);
  }
});

test('call já marcada continua ocupando o horário dela', () => {
  // Abrir a agenda não mexe em call marcada: ela segue `ocupado`, e o SDR não
  // recebe aquele horário.
  const data = '2026-12-13';
  const ocupacao = [{ownerId: 'caio', start: `${data}T15:00:00.000Z`, duration: 60}];
  const janelas = janelasDoDia({diaDaSemana: 6, data, regras: regrasAbertas('caio'), excecoes: []});
  const {blocos} = blocosDoDia({
    data, diaDaSemana: 6, regras: regrasAbertas('caio'), excecoes: [], ocupacao,
    instante, agora: Date.parse('2026-12-12T00:00:00.000Z'), duracao: DURACAO_CALL,
  });
  assert.equal(blocos.find(b => b.hora === '15:00')!.estado, 'ocupado');
  const livres = horariosQueCabem({
    data, porMembro: [{memberId: 'caio', janelas}], ocupacao,
    duracao: DURACAO_CALL, instante, agora: Date.parse('2026-12-12T00:00:00.000Z'),
  });
  assert.ok(!livres.some(h => h.hora === '15:00'), 'o horário da call não é oferecido de novo');
  assert.equal(livres.length, 23, 'as outras 23 horas continuam de pé');
});

test('o closer fecha a madrugada e o resto do dia continua aberto', () => {
  // É o gesto que a repetição "todo dia" faz em cada um dos sete dias: tirar
  // 00:00–06:00 da regra semanal.
  const data = '2026-12-13';
  const regras = [{id: 'r6', memberId: 'caio', dia: 6, inicio: '06:00', fim: '24:00'}];
  const janelas = janelasDoDia({diaDaSemana: 6, data, regras, excecoes: []});
  assert.deepEqual(janelas, [{inicio: '06:00', fim: '24:00'}]);
  const livres = horariosQueCabem({
    data, porMembro: [{memberId: 'caio', janelas}], ocupacao: [],
    duracao: DURACAO_CALL, instante, agora: Date.parse('2026-12-12T00:00:00.000Z'),
  });
  assert.equal(livres.length, 18);
  assert.equal(livres[0].hora, '06:00', 'a madrugada saiu');
});

test('semear é só para agenda vazia', () => {
  assert.ok(semNenhumHorario([]));
  // A grade comercial de antes do 08/12. Ela NÃO é vazio: é escolha de quem
  // recortou o almoço, e semear por cima apagaria isso sem rastro.
  assert.ok(!semNenhumHorario([{dia: 1}, {dia: 1}]));
});
