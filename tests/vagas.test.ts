// Recrutamento de SDR e Closer (/vagas): as perguntas de cada vaga, as
// condicionais do mercado de infoprodutos, a validação do envio, o aviso e
// quem o recebe, e o fato de o candidato NUNCA tocar no documento do CRM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PERGUNTAS_DAS_VAGAS, aplica, lerCandidatura, avisoDaCandidatura, quemAvisarVagas, type Respostas} from '../lib/vagas';
import {telaDaRota} from '../lib/telas';

const texto20 = 'Resposta com mais de vinte caracteres, para passar.';
function respostasCompletas(vaga: 'SDR' | 'Closer', mercado = 'De 1 a 2 anos'): Respostas {
  const a: Respostas = {vaga, mercado};
  for (const q of PERGUNTAS_DAS_VAGAS) {
    if (q.id in a || !aplica(q, a)) continue;
    if (q.k === 'one') a[q.id] = q.o![0];
    else if (q.k === 'many') a[q.id] = [q.o![0]];
    else if (q.k === 'tel') a[q.id] = '(11) 98877-6655';
    else if (q.k === 'email') a[q.id] = 'Candidato@Exemplo.com';
    else if (q.id === 'nome') a[q.id] = 'Pessoa de Teste';
    else a[q.id] = q.k === 'area' ? texto20 : 'Goiânia, GO';
  }
  return a;
}
const ids = (a: Respostas) => PERGUNTAS_DAS_VAGAS.filter(q => aplica(q, a)).map(q => q.id);

test('SDR recebe as perguntas do arquivo, na ordem, com a vaga na frente', () => {
  const lista = ids(respostasCompletas('SDR'));
  assert.deepEqual(lista, ['vaga', 'nome', 'whatsapp', 'email', 'cidade', 'perfil', 'experiencia', 'mercado', 'operacao', 'operacao_qual', 'nicho',
    'canais', 'volume', 'crm', 'resultado', 'resposta', 'noshow', 'horario', 'remuneracao', 'inicio', 'proatividade', 'crescimento', 'crescer_como', 'objetivo']);
});

test('Closer troca as específicas de SDR e mantém a base', () => {
  const lista = ids(respostasCompletas('Closer'));
  for (const sdr of ['canais', 'volume', 'resultado', 'resposta', 'noshow', 'experiencia', 'crescimento']) assert.ok(!lista.includes(sdr), sdr);
  for (const c of ['calls_semana', 'ticket', 'taxa_fechamento', 'objecao', 'diagnostico', 'resultado_closer', 'experiencia_closer', 'crescimento_closer',
    'nome', 'whatsapp', 'email', 'cidade', 'perfil', 'mercado', 'crm', 'horario', 'remuneracao', 'inicio', 'proatividade', 'crescer_como', 'objetivo']) assert.ok(lista.includes(c), c);
  const objecao = PERGUNTAS_DAS_VAGAS.find(q => q.id === 'objecao')!;
  assert.match(objecao.c!, /Gostei, mas vou pensar e te falo semana que vem/);
});

test('fora do mercado de infoprodutos, as três condicionais somem', () => {
  const a = respostasCompletas('SDR', 'Ainda não trabalhei nesse mercado');
  for (const id of ['operacao', 'operacao_qual', 'nicho']) assert.ok(!ids(a).includes(id), id);
  const b = respostasCompletas('SDR'); b.operacao = 'Não, só de forma independente';
  assert.ok(ids(b).includes('nicho') && !ids(b).includes('operacao_qual'));
});

test('envio completo vira candidatura com contato separado das respostas', () => {
  const r = lerCandidatura({respostas: respostasCompletas('Closer'), utm: {utm_source: 'instagram', lixo: 'x'}});
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.dados.vaga, 'closer');
  assert.equal(r.dados.whatsapp, '11988776655');
  assert.equal(r.dados.email, 'candidato@exemplo.com');
  assert.deepEqual(r.dados.utm, {utm_source: 'instagram'});
  assert.ok(!r.dados.respostas.some(([p]) => /nome completo|WhatsApp com DDD/.test(p)));
  assert.ok(r.dados.respostas.some(([p, v]) => /taxa de fechamento/.test(p) && v));
});

test('a validação do servidor recusa o que a página recusaria', () => {
  const sem = respostasCompletas('SDR'); delete sem.noshow;
  assert.equal(lerCandidatura({respostas: sem}).ok, false);
  const curta = respostasCompletas('SDR'); curta.resposta = 'curto';
  assert.equal(lerCandidatura({respostas: curta}).ok, false);
  const tel = respostasCompletas('SDR'); tel.whatsapp = '1234';
  assert.equal(lerCandidatura({respostas: tel}).ok, false);
  const opcao = respostasCompletas('SDR'); opcao.inicio = 'Amanhã cedo';
  assert.equal(lerCandidatura({respostas: opcao}).ok, false);
  const outro = respostasCompletas('SDR'); outro.nicho = ['Outro'];
  assert.equal(lerCandidatura({respostas: outro}).ok, false);
  outro.nicho_outro = 'Infoproduto de nutrição';
  const ok = lerCandidatura({respostas: outro});
  assert.ok(ok.ok && ok.dados.respostas.some(([, v]) => v === 'Outro: Infoproduto de nutrição'));
  assert.equal(lerCandidatura({respostas: {...respostasCompletas('SDR'), vaga: 'Gerente'}}).ok, false);
});

test('aviso: título pela vaga, corpo com nome e cidade, sem telefone nem e-mail', () => {
  const a = avisoDaCandidatura('closer', 'Pessoa de Teste', 'Goiânia, GO', 'x1');
  assert.equal(a.titulo, 'Nova candidatura | Vaga de Closer');
  assert.equal(a.texto, 'Pessoa de Teste · Goiânia, GO');
  assert.equal(avisoDaCandidatura('sdr', 'A B', 'C', 'x2').titulo, 'Nova candidatura | Vaga de SDR');
});

test('o aviso vai só para o dono e os Administradores', () => {
  const m = (id: string, role: string, email: string, active = true) => ({id, role, email, active}) as never;
  const lista = quemAvisarVagas({ownerId: 'd', members: [m('d', 'Gestor', 'dono@x.com'), m('a', 'Administrador', 'adm@x.com'), m('g', 'Gestor', 'g@x.com'),
    m('s', 'SDR', 's@x.com'), m('c', 'Closer', 'c@x.com'), m('i', 'Administrador', 'i@x.com', false)]});
  assert.deepEqual(lista.map(p => p.email), ['dono@x.com', 'adm@x.com']);
});

test('candidato não entra no documento do CRM e a base é só de admin', () => {
  const rota = readFileSync('app/api/vagas/route.ts', 'utf8');
  assert.ok(!/gravarFormulario|UPDATE crm_workspaces|registrarResposta/.test(rota), 'a rota pública não pode escrever no CRM');
  const base = readFileSync('app/api/candidatos/route.ts', 'utf8');
  assert.match(base, /ehAdmin\(actor\)/);
  assert.equal(telaDaRota('/api/candidatos'), 'forms');
});
