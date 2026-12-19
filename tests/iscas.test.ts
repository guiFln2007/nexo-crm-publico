// Métricas por isca: qual post trouxe gente que COMPRA.
//
// O que este arquivo cobra é a ORDEM DE CONFIANÇA da atribuição, que é o
// coração da feature: um número que mistura "a Meta disse" com "o SDR achou"
// não serve para decidir onde gastar o próximo story. E a linha "sem
// identificação", que é o que faz alguém ir atribuir.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLATAFORMAS, atribuirIsca, grupoDa, normalizar, numerosPorIsca, resumoDoGrupo, veioDeIsca,
  type Isca,
} from '../lib/iscas';
import {mutateState} from '../lib/commands';
import {emptyState, type Actor, type Deal} from '../lib/crm';

const OPERACAO = 'Meu projeto';
const isca = (over: Partial<Isca> = {}): Isca => ({
  id: 'i1', project: OPERACAO, plataforma: 'instagram-story', titulo: 'Story do PDF',
  data: '2026-12-01T12:00:00.000Z', link: '', palavraChave: 'PDF', ref: '', storyId: '',
  ativa: true, criadaEm: '2026-12-01T12:00:00.000Z', ...over,
});
const ator = (extra: Partial<Actor> = {}): Actor => ({
  isOwner: true, projects: [OPERACAO], id: 'dono', name: 'Gui', role: 'Administrador',
  allLeads: true, finance: true, export: true, ...extra,
});

test('a ordem de confianca: story vence ref, que vence palavra-chave', () => {
  const iscas = [
    isca({id: 'porStory', storyId: 'STORY-1', palavraChave: '', ref: ''}),
    isca({id: 'porRef', ref: 'pdf-dez', palavraChave: ''}),
    isca({id: 'porPalavra', palavraChave: 'PDF'}),
  ];
  const tudo = {iscas, project: OPERACAO, storyId: 'STORY-1', ref: 'pdf-dez', primeiraMensagem: 'quero o PDF'};
  assert.deepEqual(atribuirIsca(tudo), {iscaId: 'porStory', como: 'story'}, 'a Meta dizendo vale mais');
  assert.deepEqual(atribuirIsca({...tudo, storyId: undefined}), {iscaId: 'porRef', como: 'ref'});
  assert.deepEqual(atribuirIsca({...tudo, storyId: undefined, ref: undefined}), {iscaId: 'porPalavra', como: 'palavra'});
  assert.equal(atribuirIsca({iscas, project: OPERACAO}), null, 'sem sinal nenhum, sem isca');
});

test('a palavra-chave casa por PALAVRA INTEIRA, sem acento e sem caixa', () => {
  const iscas = [isca({palavraChave: 'PDF'})];
  const casa = (texto: string) => atribuirIsca({iscas, project: OPERACAO, primeiraMensagem: texto})?.iscaId;
  assert.equal(casa('quero o pdf'), 'i1');
  assert.equal(casa('PDF'), 'i1');
  assert.equal(casa('Me manda o PDF, por favor!'), 'i1');
  assert.equal(casa('pdfzinho'), undefined, 'dentro de outra palavra nao conta');
  assert.equal(casa('quero o material'), undefined);
  // Sem isto, uma isca com a palavra "oi" casaria com metade das conversas.
  assert.equal(normalizar('Acai, PDF!'), 'acai  pdf');
});

test('isca inativa ou de outra operacao nao e atribuida', () => {
  assert.equal(atribuirIsca({iscas: [isca({ativa: false})], project: OPERACAO, primeiraMensagem: 'pdf'}), null);
  assert.equal(atribuirIsca({iscas: [isca({project: 'Outra'})], project: OPERACAO, primeiraMensagem: 'pdf'}), null);
});

test('os numeros de uma isca: respondeu, fechou, faturou', () => {
  const s = emptyState({userId: 'dono', displayName: 'Gui', email: 'g@x.test'});
  s.projects = [OPERACAO];
  s.iscas = [isca({id: 'A'}), isca({id: 'B', titulo: 'Outra'})];
  const lead = (id: string, iscaId: string | null, stage: Deal['stage'], valor = 0): Deal => ({
    ...({} as Deal), id, contactId: `c-${id}`, project: OPERACAO, stage, source: 'Instagram',
    product: '', campaign: '', ownerId: 'dono', sdrId: '', closerId: '', value: valor, tags: [], notes: '',
    createdAt: '2026-12-02T10:00:00.000Z', updatedAt: '2026-12-02T10:00:00.000Z',
    history: [], attachments: [], fields: {},
    ...(iscaId ? {isca: {iscaId, como: 'manual' as const, em: '2026-12-02T10:00:00.000Z'}} : {}),
  });
  s.deals = [
    lead('1', 'A', 'won', 250000), lead('2', 'A', 'lost'), lead('3', 'A', 'conversation'),
    lead('4', 'B', 'won', 100000), lead('5', 'B', 'won', 100000),
    lead('6', null, 'conversation'),
  ];
  s.meetings = [
    {id: 'm1', title: 'Call', dealId: '1', ownerId: 'dono', start: '2026-12-03T10:00:00.000Z', duration: 60, notes: '', status: 'Realizada', link: ''},
    {id: 'm2', title: 'Call', dealId: '2', ownerId: 'dono', start: '2026-12-03T11:00:00.000Z', duration: 60, notes: '', status: 'No-show', link: ''},
  ];
  const {linhas, semIsca} = numerosPorIsca({state: s, project: OPERACAO});
  const a = linhas.find((l) => l.isca.id === 'A')!;
  assert.equal(a.responderam, 3);
  assert.equal(a.fecharam, 1);
  assert.equal(a.faturamentoCents, 250000);
  assert.equal(a.callsMarcadas, 2);
  assert.equal(a.noShow, 1);
  assert.equal(a.taxaFechamento, 33, 'uma venda em tres respostas');

  const b = linhas.find((l) => l.isca.id === 'B')!;
  assert.equal(b.fecharam, 2);
  assert.equal(b.taxaFechamento, 100);
  /* O caso do Gui: a B teve menos gente e vendeu mais. E isso que a tela
     precisa deixar obvio. */
  assert.ok(b.taxaFechamento > a.taxaFechamento);

  assert.equal(semIsca.leads, 1, 'o lead sem isca aparece na linha propria');
});

test('a linha "sem identificacao" pega quem veio de story e ninguem atribuiu', () => {
  const s = {funnels: [{id: 'f1', name: 'Story de isca'}, {id: 'f2', name: 'Indicacao'}]};
  const lead = (funnelId: string, source: string) => ({...({} as Deal), funnelId, source} as Deal);
  assert.ok(veioDeIsca(lead('f1', 'WhatsApp'), s), 'funil com "story" no nome');
  assert.ok(veioDeIsca(lead('f2', 'Instagram'), s), 'ou origem Instagram');
  assert.ok(!veioDeIsca(lead('f2', 'WhatsApp'), s));
});

test('o resumo do grupo e o numero do icone', () => {
  const s = emptyState({userId: 'dono', displayName: 'G', email: 'g@x.test'});
  s.projects = [OPERACAO];
  s.iscas = [isca({id: 'ig'}), isca({id: 'yt', plataforma: 'youtube'})];
  s.deals = [];
  const {linhas} = numerosPorIsca({state: s, project: OPERACAO});
  assert.equal(resumoDoGrupo(linhas, 'instagram').iscas, 1);
  assert.equal(resumoDoGrupo(linhas, 'youtube').iscas, 1);
  assert.equal(grupoDa('instagram-story'), 'instagram');
  assert.equal(grupoDa('instagram-post'), 'instagram');
  assert.equal(grupoDa('youtube'), 'youtube');
  assert.equal(PLATAFORMAS.length, 4);
});

test('o comando cadastra a isca, e so a gestao pode', () => {
  let s = emptyState({userId: 'dono', displayName: 'G', email: 'g@x.test'});
  s.projects = [OPERACAO];
  s = mutateState(s, {type: 'isca.salvar', payload: {project: OPERACAO, plataforma: 'youtube', titulo: 'Video do metodo', palavraChave: 'METODO'}}, ator());
  assert.equal(s.iscas?.length, 1);
  assert.equal(s.iscas?.[0].titulo, 'Video do metodo');
  assert.equal(s.iscas?.[0].ativa, true);
  assert.throws(
    () => mutateState(s, {type: 'isca.salvar', payload: {project: OPERACAO, plataforma: 'youtube', titulo: 'x'}}, ator({isOwner: false, role: 'Closer'})),
    /gest/i,
  );
});

test('editar a isca preserva o id, e PAUSAR tira ela da atribuicao', () => {
  /* Pausar, e nunca apagar: lead ja atribuido aponta para esta isca, e apagar
     apagaria de onde ele veio. */
  let s = emptyState({userId: 'dono', displayName: 'G', email: 'g@x.test'});
  s.projects = [OPERACAO];
  s = mutateState(s, {type: 'isca.salvar', payload: {project: OPERACAO, plataforma: 'instagram-story', titulo: 'Story', palavraChave: 'PDF'}}, ator());
  const antes = s.iscas![0];
  s = mutateState(s, {type: 'isca.salvar', payload: {...antes, titulo: 'Story do PDF', ativa: false}}, ator());
  assert.equal(s.iscas?.length, 1, 'editar nao cria uma segunda isca');
  assert.equal(s.iscas?.[0].id, antes.id);
  assert.equal(s.iscas?.[0].criadaEm, antes.criadaEm);
  assert.equal(s.iscas?.[0].titulo, 'Story do PDF');
  assert.equal(s.iscas?.[0].ativa, false);
  assert.equal(atribuirIsca({iscas: s.iscas!, project: OPERACAO, primeiraMensagem: 'quero o PDF'}), null);
});

test('o SDR escolhe a isca no cadastro, e isso fica como "manual"', () => {
  let s = emptyState({userId: 'dono', displayName: 'G', email: 'g@x.test'});
  s.projects = [OPERACAO];
  s = mutateState(s, {type: 'isca.salvar', payload: {project: OPERACAO, plataforma: 'instagram-story', titulo: 'Story', palavraChave: 'PDF'}}, ator());
  const iscaId = s.iscas![0].id;
  s = mutateState(s, {type: 'lead.save', payload: {project: OPERACAO, name: 'Fulano', source: 'Instagram', iscaId}}, ator());
  assert.equal(s.deals[0].isca?.iscaId, iscaId);
  assert.equal(s.deals[0].isca?.como, 'manual');
});

test('sem escolha, a palavra-chave da primeira mensagem atribui sozinha', () => {
  let s = emptyState({userId: 'dono', displayName: 'G', email: 'g@x.test'});
  s.projects = [OPERACAO];
  s = mutateState(s, {type: 'isca.salvar', payload: {project: OPERACAO, plataforma: 'instagram-story', titulo: 'Story', palavraChave: 'PDF'}}, ator());
  s = mutateState(s, {type: 'lead.save', payload: {project: OPERACAO, name: 'Fulano', source: 'Instagram', primeiraMensagem: 'oi, quero o PDF'}}, ator());
  assert.equal(s.deals[0].isca?.iscaId, s.iscas![0].id);
  assert.equal(s.deals[0].isca?.como, 'palavra');
});

test('o parser do Instagram passa a LER reply_to.story e referral.ref', async () => {
  /* Os dois campos ja vinham no payload da Meta e eram descartados. Sem eles,
     a atribuicao automatica por story nunca teria como existir. */
  const {normalizeInstagramWebhook} = await import('../lib/instagram-webhook');
  const agora = Date.now();
  /* Os ids precisam ser numericos: o parser so aceita id de conta e de remetente
     no formato da Meta (5 a 40 digitos). */
  const corpo = {
    object: 'instagram',
    entry: [{
      id: '17841400000000001',
      messaging: [{
        sender: {id: '900000000000009'}, recipient: {id: '17841400000000001'}, timestamp: agora - 1000,
        message: {mid: 'MID-1', text: 'quero o PDF', reply_to: {story: {id: 'STORY-77', url: 'https://x'}}},
        referral: {ref: 'pdf-dez', source: 'IGME'},
      }],
    }],
  };
  const r = await normalizeInstagramWebhook(corpo, [{accountId: '17841400000000001', project: OPERACAO}], agora);
  assert.equal(r.events.length, 1);
  const e = r.events[0] as {storyId?: string; ref?: string};
  assert.equal(e.storyId, 'STORY-77', 'o id da story respondida');
  assert.equal(e.ref, 'pdf-dez', 'e o ref do link ig.me');
});

test('sem esses campos, o parser continua igual ao que era', () => {
  // A mudanca nao pode quebrar quem nao manda story nem ref.
  return import('../lib/instagram-webhook').then(async ({normalizeInstagramWebhook}) => {
    const agora = Date.now();
    const corpo = {
      object: 'instagram',
      entry: [{id: '17841400000000001', messaging: [{
        sender: {id: '900000000000009'}, recipient: {id: '17841400000000001'}, timestamp: agora - 1000,
        message: {mid: 'MID-2', text: 'oi'},
      }]}],
    };
    const r = await normalizeInstagramWebhook(corpo, [{accountId: '17841400000000001', project: OPERACAO}], agora);
    assert.equal(r.events.length, 1);
    const e = r.events[0] as {storyId?: string; ref?: string};
    assert.equal(e.storyId, undefined);
    assert.equal(e.ref, undefined);
  });
});
