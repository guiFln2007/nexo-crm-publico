// "Ver todos juntos": os horários somados dos closers.
//
// Por que existe. Na grade de UMA pessoa, duas pílulas no mesmo horário
// ficariam uma em cima da outra, e por isso `horariosQueCabem` entrega o
// horário ao PRIMEIRO closer que o oferece. Com as quatro agendas abertas
// 24/7 desde 08/12 isso ficou impossível de ler: o primeiro da lista fica com
// as 24 horas do dia e os outros três aparecem com ZERO, enquanto os cards de
// escolha dizem que cada um tem 50 horas livres. Dois números para a mesma
// pergunta é o que faz o SDR desconfiar dos dois.
//
// `horariosDeTodos` responde outra pergunta — "quem pode atender às 10:00?" —
// e por isso não precisa descartar ninguém: uma linha por horário, com a
// lista de quem está livre nele.
import test from 'node:test';
import assert from 'node:assert/strict';
import {horariosDeTodos, resumirCloser} from '../components/agenda-escolha';
import {horariosQueCabem} from '../lib/agenda-regras';
import {instante, DURACAO_CALL} from '../lib/agenda';

const CLOSERS = [
  {id: 'caio', nome: 'Closer Sênior'},
  {id: 'acacio', nome: 'Acácio'},
  {id: 'mateus', nome: 'Closer Dois'},
  {id: 'felipe', nome: 'Closer Um'},
];
const DIA = '2027-03-10';          // quarta, bem longe de hoje
const ANTES = Date.parse(`${DIA}T00:00:00.000Z`) - 86_400_000;
const aberto24h = [{inicio: '00:00', fim: '24:00'}];
const janelas = (ids: string[]) => ({[DIA]: Object.fromEntries(ids.map(id => [id, aberto24h]))});

test('cada horário lista TODOS os closers livres nele', () => {
  const todos = horariosDeTodos({
    dias: [DIA], closers: CLOSERS, janelasPorDia: janelas(CLOSERS.map(c => c.id)),
    ocupacao: [], duracao: DURACAO_CALL, instante, agora: ANTES,
  });
  assert.equal(todos.length, 24, 'o dia inteiro, de hora em hora');
  assert.equal(todos[0].hora, '00:00');
  assert.equal(todos[23].hora, '23:00');
  for (const h of todos) assert.equal(h.livres.length, 4, `${h.hora} devia ter os quatro`);
});

test('é a correção de leitura do que a grade de um closer só precisa descartar', () => {
  /* O contraste que motivou a tela: a MESMA entrada, nas duas funções. */
  const porMembro = CLOSERS.map(c => ({memberId: c.id, janelas: aberto24h}));
  const naGrade = horariosQueCabem({
    data: DIA, porMembro, ocupacao: [], duracao: DURACAO_CALL, instante, agora: ANTES, folgaMinutos: 0,
  });
  const donos = new Set(naGrade.map(s => s.memberId));
  assert.equal(donos.size, 1, 'na grade, o primeiro closer fica com todas as pílulas');

  const todos = horariosDeTodos({
    dias: [DIA], closers: CLOSERS, janelasPorDia: janelas(CLOSERS.map(c => c.id)),
    ocupacao: [], duracao: DURACAO_CALL, instante, agora: ANTES,
  });
  const vistos = new Set(todos.flatMap(h => h.livres.map(q => q.id)));
  assert.equal(vistos.size, 4, 'na visão somada, os quatro aparecem');
});

test('call marcada tira SÓ o closer dela daquele horário', () => {
  const todos = horariosDeTodos({
    dias: [DIA], closers: CLOSERS, janelasPorDia: janelas(CLOSERS.map(c => c.id)),
    ocupacao: [{ownerId: 'caio', start: instante(DIA, '10:00') ? new Date(instante(DIA, '10:00')).toISOString() : '', duration: 60}],
    duracao: DURACAO_CALL, instante, agora: ANTES,
  });
  const dezHoras = todos.find(h => h.hora === '10:00');
  assert.ok(dezHoras, 'as 10:00 continuam existindo');
  assert.deepEqual(dezHoras.livres.map(q => q.id), ['acacio', 'mateus', 'felipe'],
    'o Caio sai, os outros três ficam');
  assert.equal(todos.find(h => h.hora === '11:00')?.livres.length, 4, 'as 11:00 não são tocadas');
});

test('quem não abriu agenda não aparece em horário nenhum', () => {
  const todos = horariosDeTodos({
    dias: [DIA], closers: CLOSERS, janelasPorDia: janelas(['caio', 'felipe']),
    ocupacao: [], duracao: DURACAO_CALL, instante, agora: ANTES,
  });
  const vistos = new Set(todos.flatMap(h => h.livres.map(q => q.id)));
  assert.deepEqual([...vistos].sort(), ['caio', 'felipe']);
});

test('nada do passado entra na lista', () => {
  const meioDia = instante(DIA, '12:00');
  const todos = horariosDeTodos({
    dias: [DIA], closers: CLOSERS, janelasPorDia: janelas(CLOSERS.map(c => c.id)),
    ocupacao: [], duracao: DURACAO_CALL, instante, agora: meioDia,
  });
  assert.equal(todos[0].hora, '12:00', 'o primeiro é o próprio instante, que ainda cabe');
  assert.ok(todos.every(h => instante(DIA, h.hora) >= meioDia));
});

test('o card do closer separa o que é de HOJE do que é da semana', () => {
  /* A pergunta do SDR com o lead na linha é "tem horário hoje?". Mostrar só o
     total da semana faz um closer sem nenhuma brecha hoje parecer disponível. */
  const amanha = '2027-03-11';
  const resumo = resumirCloser(
    CLOSERS[0], [DIA, amanha],
    {[DIA]: {caio: aberto24h}, [amanha]: {caio: aberto24h}},
    [], ANTES, DIA,
  );
  assert.equal(resumo.minutosHoje, 24 * 60, 'hoje conta o dia inteiro');
  assert.equal(resumo.minutosLivres, 48 * 60, 'a semana soma os dois dias');
  assert.ok(resumo.minutosHoje < resumo.minutosLivres, 'são números diferentes, e é esse o ponto');
});
