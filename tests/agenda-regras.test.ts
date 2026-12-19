import test from 'node:test';
import assert from 'node:assert/strict';
import {blocosDoDia, conflita, faixaCurta, fatiarNaMeiaNoite, horariosQueCabem, janelasDoDia, minutos, subtrair, unir, type Excecao, type Regra} from '../lib/agenda-regras';
import {instante} from '../lib/agenda';

const regra = (dia: number, inicio: string, fim: string, memberId = 'caio'): Regra =>
 ({id: `r-${dia}-${inicio}`, memberId, dia, inicio, fim});
const excecao = (data: string, tipo: Excecao['tipo'], inicio: string | null = null, fim: string | null = null, memberId = 'caio'): Excecao =>
 ({id: `e-${data}-${tipo}-${inicio}`, memberId, data, tipo, inicio, fim});

// 2026-11-27 é uma sexta-feira.
const SEXTA = '2026-11-27';
const faixas = (f: {inicio: string; fim: string}[]) => f.map(x => `${x.inicio}-${x.fim}`);

test('faixas que se encostam viram uma só', () => {
 assert.deepEqual(faixas(unir([{inicio: '09:00', fim: '12:00'}, {inicio: '12:00', fim: '14:00'}])), ['09:00-14:00']);
 assert.deepEqual(faixas(unir([{inicio: '14:00', fim: '16:00'}, {inicio: '09:00', fim: '12:00'}])), ['09:00-12:00', '14:00-16:00']);
 // Faixa invertida ou vazia não entra.
 assert.deepEqual(unir([{inicio: '12:00', fim: '09:00'}, {inicio: '10:00', fim: '10:00'}]), []);
});

test('subtrair corta no meio, nas pontas e inteiro', () => {
 const base = [{inicio: '09:00', fim: '18:00'}];
 assert.deepEqual(faixas(subtrair(base, [{inicio: '12:00', fim: '13:00'}])), ['09:00-12:00', '13:00-18:00']);
 assert.deepEqual(faixas(subtrair(base, [{inicio: '08:00', fim: '10:00'}])), ['10:00-18:00']);
 assert.deepEqual(faixas(subtrair(base, [{inicio: '17:00', fim: '20:00'}])), ['09:00-17:00']);
 assert.deepEqual(subtrair(base, [{inicio: '08:00', fim: '19:00'}]), []);
 assert.deepEqual(faixas(subtrair(base, [{inicio: '20:00', fim: '21:00'}])), ['09:00-18:00'], 'corte fora não muda nada');
});

test('o dia normal segue a regra semanal', () => {
 const j = janelasDoDia({diaDaSemana: 5, data: SEXTA, regras: [regra(5, '09:00', '12:00'), regra(5, '14:00', '19:00')], excecoes: []});
 assert.deepEqual(faixas(j), ['09:00-12:00', '14:00-19:00']);
});

test('exceção "livre" abre horário só naquele dia', () => {
 const regras = [regra(5, '09:00', '12:00')];
 const j = janelasDoDia({diaDaSemana: 5, data: SEXTA, regras, excecoes: [excecao(SEXTA, 'livre', '19:00', '21:00')]});
 assert.deepEqual(faixas(j), ['09:00-12:00', '19:00-21:00']);
 // No sábado seguinte, a exceção não existe.
 assert.deepEqual(faixas(janelasDoDia({diaDaSemana: 5, data: '2026-12-04', regras, excecoes: [excecao(SEXTA, 'livre', '19:00', '21:00')]})), ['09:00-12:00']);
});

test('exceção "bloqueado" corta o que a regra abria', () => {
 const regras = [regra(5, '09:00', '18:00')];
 const j = janelasDoDia({diaDaSemana: 5, data: SEXTA, regras, excecoes: [excecao(SEXTA, 'bloqueado', '12:00', '14:00')]});
 assert.deepEqual(faixas(j), ['09:00-12:00', '14:00-18:00']);
});

test('bloquear o dia todo fecha tudo, inclusive o que a exceção tinha aberto', () => {
 const j = janelasDoDia({
  diaDaSemana: 5, data: SEXTA,
  regras: [regra(5, '09:00', '18:00')],
  excecoes: [excecao(SEXTA, 'livre', '19:00', '21:00'), excecao(SEXTA, 'bloqueado')],
 });
 assert.deepEqual(j, [], 'folga é folga');
});

test('bloquear vence o abrir no mesmo intervalo', () => {
 // A ordem é: regra, depois o que abre, e o que fecha por último.
 const j = janelasDoDia({
  diaDaSemana: 5, data: SEXTA, regras: [],
  excecoes: [excecao(SEXTA, 'livre', '09:00', '18:00'), excecao(SEXTA, 'bloqueado', '10:00', '11:00')],
 });
 assert.deepEqual(faixas(j), ['09:00-10:00', '11:00-18:00']);
});

// --- a grade que a tela desenha ---------------------------------------------
const agora = instante(SEXTA, '08:00');

test('o bloco é livre dentro da janela, fora dela não, e ocupado quando tem call', () => {
 const {blocos} = blocosDoDia({
  data: SEXTA, diaDaSemana: 5,
  regras: [regra(5, '09:00', '11:00')], excecoes: [],
  ocupacao: [{ownerId: 'caio', start: new Date(instante(SEXTA, '10:00')).toISOString(), duration: 30}],
  instante, agora, de: '08:00', ate: '12:00',
 });
 const por = (h: string) => blocos.find(b => b.hora === h)?.estado;
 assert.equal(por('08:00'), 'fora', 'antes da janela');
 assert.equal(por('09:00'), 'livre');
 assert.equal(por('09:30'), 'livre');
 assert.equal(por('10:00'), 'ocupado', 'tem call');
 assert.equal(por('10:30'), 'livre');
 assert.equal(por('11:00'), 'fora', 'a janela acabou');
});

test('horário que já passou não é oferecido como livre', () => {
 const {blocos} = blocosDoDia({
  data: SEXTA, diaDaSemana: 5, regras: [regra(5, '07:00', '12:00')], excecoes: [],
  ocupacao: [], instante, agora: instante(SEXTA, '10:00'), de: '07:00', ate: '12:00',
 });
 assert.equal(blocos.find(b => b.hora === '09:00')?.estado, 'passado');
 assert.equal(blocos.find(b => b.hora === '11:00')?.estado, 'livre');
});

test('a call de outro cai como ocupado, e o bloco não diz de quem é', () => {
 const {blocos} = blocosDoDia({
  data: SEXTA, diaDaSemana: 5, regras: [regra(5, '09:00', '12:00')], excecoes: [],
  ocupacao: [{ownerId: 'caio', start: new Date(instante(SEXTA, '09:00')).toISOString(), duration: 60}],
  instante, agora, de: '09:00', ate: '12:00',
 });
 const ocupados = blocos.filter(b => b.estado === 'ocupado');
 assert.deepEqual(ocupados.map(b => b.hora), ['09:00', '09:30'], 'uma call de 60 min ocupa dois blocos');
 assert.equal(Object.keys(ocupados[0]).join(','), 'hora,estado', 'o bloco não carrega dado nenhum do lead');
});

test('dia bloqueado não tem bloco livre nenhum', () => {
 const {blocos, janelas} = blocosDoDia({
  data: SEXTA, diaDaSemana: 5, regras: [regra(5, '09:00', '18:00')],
  excecoes: [excecao(SEXTA, 'bloqueado')], ocupacao: [], instante, agora, de: '07:00', ate: '22:00',
 });
 assert.deepEqual(janelas, []);
 assert.equal(blocos.some(b => b.estado === 'livre'), false);
});

test('faixa nova que encosta em outra é conflito', () => {
 const existentes = [{inicio: '09:00', fim: '12:00'}];
 assert.equal(conflita({inicio: '11:00', fim: '13:00'}, existentes), true);
 assert.equal(conflita({inicio: '12:00', fim: '13:00'}, existentes), false, 'encostar na borda não é sobrepor');
 assert.equal(conflita({inicio: '08:00', fim: '09:00'}, existentes), false);
 assert.equal(conflita({inicio: '10:00', fim: '11:00'}, existentes), true, 'dentro conta');
});

// --- a faixa que atravessa a meia-noite -------------------------------------
//
// "22:00 às 03:00" numa terça. O banco guarda por dia, então ela é partida na
// porta: terça 22–24 e quarta 00–03. Estes testes existem porque antes a faixa
// invertida era DESCARTADA EM SILÊNCIO pelo `unir` — sem erro, sem linha no
// banco, sem nada na tela.

const QUARTA = '2026-12-09';
const TERCA = '2026-12-08';

test('a faixa que vira a meia-noite é partida em dois dias', () => {
 assert.deepEqual(fatiarNaMeiaNoite('22:00', '03:00'), [
  {diasDepois: 0, inicio: '22:00', fim: '24:00'},
  {diasDepois: 1, inicio: '00:00', fim: '03:00'},
 ]);
 // Faixa normal continua uma só.
 assert.deepEqual(fatiarNaMeiaNoite('14:00', '19:00'), [{diasDepois: 0, inicio: '14:00', fim: '19:00'}]);
 // "até 00:00" é a meia-noite que FECHA o dia, e não faixa de duração zero.
 assert.deepEqual(fatiarNaMeiaNoite('22:00', '00:00'), [{diasDepois: 0, inicio: '22:00', fim: '24:00'}]);
 // Até 24:00 também não atravessa nada.
 assert.deepEqual(fatiarNaMeiaNoite('23:30', '24:00'), [{diasDepois: 0, inicio: '23:30', fim: '24:00'}]);
});

test('os dois pedaços viram janela em cada um dos dias', () => {
 // 2026-12-08 é terça (dia 2), 2026-12-09 é quarta (dia 3).
 const regras = [regra(2, '22:00', '24:00'), regra(3, '00:00', '03:00')];
 assert.deepEqual(faixas(janelasDoDia({diaDaSemana: 2, data: TERCA, regras, excecoes: []})), ['22:00-24:00']);
 assert.deepEqual(faixas(janelasDoDia({diaDaSemana: 3, data: QUARTA, regras, excecoes: []})), ['00:00-03:00']);
});

test('só este dia: a exceção da madrugada cai na data seguinte', () => {
 const excecoes = [excecao(TERCA, 'livre', '22:00', '24:00'), excecao(QUARTA, 'livre', '00:00', '03:00')];
 assert.deepEqual(faixas(janelasDoDia({diaDaSemana: 2, data: TERCA, regras: [], excecoes})), ['22:00-24:00']);
 assert.deepEqual(faixas(janelasDoDia({diaDaSemana: 3, data: QUARTA, regras: [], excecoes})), ['00:00-03:00']);
 // E na quinta não sobra nada: exceção é de uma data só.
 assert.deepEqual(janelasDoDia({diaDaSemana: 4, data: '2026-12-10', regras: [], excecoes}), []);
});

test('a grade padrão é o dia INTEIRO, sem teto de 22h', () => {
 const {blocos} = blocosDoDia({
  data: QUARTA, diaDaSemana: 3,
  regras: [regra(3, '00:00', '03:00'), regra(3, '22:00', '24:00')], excecoes: [],
  ocupacao: [], instante, agora: instante('2026-12-01', '12:00'), duracao: 60,
 });
 assert.equal(blocos.length, 48, 'quarenta e oito blocos de meia hora');
 assert.equal(blocos[0].hora, '00:00');
 assert.equal(blocos[blocos.length - 1].hora, '23:30');
 const por = (h: string) => blocos.find(b => b.hora === h)?.estado;
 assert.equal(por('02:00'), 'livre', 'a última call que cabe na faixa até 03:00');
 assert.equal(por('02:30'), 'fora', 'uma call de uma hora não cabe mais aqui');
 assert.equal(por('23:00'), 'livre', 'a noite é horário como qualquer outro');
});

test('o último começo possível é o fim da faixa menos a duração da call', () => {
 // É a conta que as pílulas do SDR fazem: faixa até 03:00, call de 60 min,
 // último começo às 02:00.
 const comecos = (inicio: string, fim: string, duracao: number) => {
  const out: string[] = [];
  for (let m = minutos(inicio); m + duracao <= minutos(fim); m += duracao) {
   out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return out;
 };
 assert.deepEqual(comecos('00:00', '03:00', 60), ['00:00', '01:00', '02:00']);
 assert.deepEqual(comecos('22:00', '24:00', 60), ['22:00', '23:00']);
 // Faixa com ponta quebrada: ancorada no início dela, e não na hora cheia.
 assert.deepEqual(comecos('22:30', '24:00', 60), ['22:30']);
});


// --- a fonte única dos horários do SDR --------------------------------------
//
// `horariosQueCabem` responde "que horas dá para marcar" para a Agenda E para o
// modal de marcar call do pipeline. Eram duas contas parecidas em dois
// arquivos, e elas divergiam: a Agenda andava de hora em hora e o modal de
// meia em meia, então o mesmo closer oferecia horários diferentes em duas
// telas. Estes testes cobram a conta uma vez.

const SEG = '2026-12-07';
const ANTES = instante(SEG, '00:00') - 60 * 60_000;
const horas = (h: {hora: string}[]) => h.map(x => x.hora);
const umMembro = (janelas: {inicio: string; fim: string}[], memberId = 'caio') => [{memberId, janelas}];

test('o horário começa no INÍCIO da faixa, e não na hora cheia', () => {
 const livres = horariosQueCabem({
  data: SEG, porMembro: umMembro([{inicio: '22:30', fim: '23:30'}]),
  ocupacao: [], duracao: 60, instante, agora: ANTES,
 });
 assert.deepEqual(horas(livres), ['22:30'], 'a faixa de 22:30 oferece 22:30');
});

test('o último horário é o que cabe inteiro na faixa', () => {
 const livres = horariosQueCabem({
  data: SEG, porMembro: umMembro([{inicio: '04:00', fim: '07:00'}]),
  ocupacao: [], duracao: 60, instante, agora: ANTES,
 });
 assert.deepEqual(horas(livres), ['04:00', '05:00', '06:00'], 'manhã cedo, e 06:00 é o último');
});

test('faixa mais curta que a call não rende horário nenhum', () => {
 // É o caso de 02/12: meia hora liberada para uma call de uma hora.
 const livres = horariosQueCabem({
  data: SEG, porMembro: umMembro([{inicio: '22:00', fim: '22:30'}]),
  ocupacao: [], duracao: 60, instante, agora: ANTES,
 });
 assert.deepEqual(livres, [], 'call de uma hora não cabe em meia hora');
 assert.equal(faixaCurta('22:00', '22:30', 60), true, 'e `faixaCurta` é quem avisa');
 assert.equal(faixaCurta('22:30', '23:30', 60), false);
 // A faixa que vira o dia é medida pela duração, não pelos números do relógio.
 assert.equal(faixaCurta('23:30', '00:30', 60), false, '23:30 às 00:30 é uma hora cheia');
});

test('call marcada tira o horário, e só do closer dela', () => {
 const ocupacao = [{ownerId: 'caio', start: new Date(instante(SEG, '15:00')).toISOString(), duration: 60}];
 const doCaio = horariosQueCabem({
  data: SEG, porMembro: umMembro([{inicio: '14:00', fim: '17:00'}]),
  ocupacao, duracao: 60, instante, agora: ANTES,
 });
 assert.deepEqual(horas(doCaio), ['14:00', '16:00'], 'as 15:00 saíram');
 const doFelipe = horariosQueCabem({
  data: SEG, porMembro: umMembro([{inicio: '14:00', fim: '17:00'}], 'felipe'),
  ocupacao, duracao: 60, instante, agora: ANTES,
 });
 assert.deepEqual(horas(doFelipe), ['14:00', '15:00', '16:00'], 'a call do Caio não fecha o Felipe');
});

test('horário no passado não é oferecido', () => {
 const livres = horariosQueCabem({
  data: SEG, porMembro: umMembro([{inicio: '09:00', fim: '12:00'}]),
  ocupacao: [], duracao: 60, instante, agora: instante(SEG, '10:30'),
 });
 assert.deepEqual(horas(livres), ['11:00'], 'às 10:30 só sobra o começo das 11:00');
});

test('dois closers não desenham pílula em cima da outra', () => {
 const livres = horariosQueCabem({
  data: SEG,
  porMembro: [
   {memberId: 'caio', janelas: [{inicio: '09:00', fim: '12:00'}]},
   {memberId: 'felipe', janelas: [{inicio: '09:30', fim: '12:30'}]},
  ],
  ocupacao: [], duracao: 60, instante, agora: ANTES,
 });
 assert.deepEqual(horas(livres), ['09:00', '10:00', '11:00']);
 assert.ok(livres.every(h => h.memberId === 'caio'), 'quem chega primeiro fica com o horário');
});

test('fim de semana é dia como qualquer outro', () => {
 // 2026-12-05 é um sábado (dia 6) e 2026-12-06 um domingo (dia 0).
 const sabado = janelasDoDia({diaDaSemana: 6, data: '2026-12-05', regras: [regra(6, '10:00', '13:00')], excecoes: []});
 assert.deepEqual(faixas(sabado), ['10:00-13:00'], 'sábado não é bloqueado em lugar nenhum');
 const livres = horariosQueCabem({
  data: '2026-12-05', porMembro: umMembro(sabado), ocupacao: [], duracao: 60,
  instante, agora: instante('2026-12-05', '00:00') - 60 * 60_000,
 });
 assert.deepEqual(horas(livres), ['10:00', '11:00', '12:00']);
 const domingo = janelasDoDia({diaDaSemana: 0, data: '2026-12-06', regras: [regra(0, '08:00', '09:00')], excecoes: []});
 assert.deepEqual(faixas(domingo), ['08:00-09:00']);
});
