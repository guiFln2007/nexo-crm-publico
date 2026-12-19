// O closer guardado no navegador pode não existir mais.
//
// O defeito que este arquivo existe para impedir, e que travou a operação em
// 10/12: a Agenda lembra o closer que o SDR escolheu, no `localStorage`
// (`nexo-agenda-closer`). Essa escolha sobrevive a tudo — o closer sair do
// time, perder a função, ser desativado, ou trocar de id, que é o que a
// unificação de 30/11 fez com quem tinha dois.
//
// Quando o id guardado não está mais na lista de closers que a rota devolve,
// DUAS contas da tela dizem "ninguém" ao mesmo tempo:
//
//   - `closersVisiveis` filtra a lista por aquele id e fica VAZIA, então
//     `slotsDoDia` recebe `porMembro: []` e a grade não desenha uma única
//     pílula de horário;
//   - `escolhendo` é falso, porque ele só abre a tela "Para quem é a call?"
//     com o filtro VAZIO — e o filtro não está vazio, está errado.
//
// O resultado é a pior combinação possível: o SDR abre a Agenda, vê a semana
// inteira sem nenhum horário de nenhum closer, e não recebe a tela de escolha
// que o tiraria de lá. Sem erro no console, sem aviso, sem saída. A tela de
// escolha dos cards continuava dizendo "50,5 h livres" para cada closer,
// porque `resumirCloser` conta por pessoa e não passa pelo filtro.
//
// O conserto é derivar o filtro em vez de confiar no que está guardado:
// filtro que não casa com ninguém é filtro que não existe. É teste de CÓDIGO,
// como `equipe-ids`, e pela mesma razão — com o filtro apontando para um
// fantasma a tela CONTINUA FUNCIONANDO, só não mostra nada, que é exatamente
// por que isso passou batido.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

/* Caminho a partir da raiz do projeto, e não de `import.meta.url`: o teste é
   empacotado para `.sites-runtime/tests` antes de rodar, e lá o relativo
   aponta para uma pasta que não existe. */
const fonte = readFileSync('components/agenda-calendario.tsx', 'utf8');

test('o que vem do localStorage não é usado como filtro direto', () => {
  /* O `useState` do valor lembrado não pode chamar-se `closerFiltro`: quem
     filtra a lista tem de ser o valor já conferido contra os closers de
     verdade. */
  assert.match(
    fonte,
    /const \[closerGuardado, setCloserFiltro\] = useState\(\(\) =>\s*\n?\s*typeof window === 'undefined' \? '' : localStorage\.getItem\('nexo-agenda-closer'\)/,
    'o valor do localStorage deve entrar como `closerGuardado`, não como `closerFiltro`',
  );
});

test('o filtro é conferido contra a lista de closers antes de valer', () => {
  const trecho = /const closerFiltro = !closerGuardado \|\| \(d\?\.closers \?\? \[\]\)\.some\(c => c\.id === closerGuardado\)\s*\n?\s*\? closerGuardado : '';/;
  assert.match(fonte, trecho, 'closerFiltro tem de cair para vazio quando o id guardado não está em d.closers');
});

test('a tela de escolha e a grade leem o MESMO filtro conferido', () => {
  /* As duas contas que diziam "ninguém" juntas. Se uma delas voltar a ler o
     valor guardado, o SDR fica preso de novo: grade vazia e nenhuma escolha. */
  assert.match(fonte, /const escolhendo = souSdrPuro && !closerFiltro;/,
    'a tela de escolha tem de abrir pelo filtro conferido');
  assert.match(fonte, /\.filter\(c => !closerFiltro \|\| c\.id === closerFiltro\)/,
    'closersVisiveis tem de recortar pelo filtro conferido');
  assert.ok(
    !/closersVisiveis[\s\S]{0,200}closerGuardado/.test(fonte),
    'closersVisiveis não pode voltar a olhar o valor guardado',
  );
});

test('depois do filtro derivado ninguém mais olha o valor guardado', () => {
  /* `closerGuardado` existe para ser conferido, uma vez. Qualquer leitura
     DEPOIS da linha que deriva o filtro é alguém voltando a confiar no que o
     navegador lembrou — que é o defeito de volta. */
  const linhas = fonte.split(/\r?\n/);
  const ondeDeriva = linhas.findIndex(l => l.includes('const closerFiltro = !closerGuardado'));
  assert.ok(ondeDeriva > 0, 'a linha que deriva closerFiltro não foi encontrada');
  const depois = linhas.slice(ondeDeriva + 2)
    .map((l, i) => [ondeDeriva + 3 + i, l] as const)
    .filter(([, l]) => l.includes('closerGuardado'));
  assert.deepEqual(depois, [],
    `closerGuardado lido depois do filtro derivado: ${depois.map(([n]) => `linha ${n}`).join(', ')}`);
});
