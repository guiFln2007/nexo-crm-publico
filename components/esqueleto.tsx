'use client';

// O desenho da tela antes de a tela existir.
//
// Trocar de tela mostrava um branco e, às vezes, a palavra "carregando" —
// que não diz nada sobre o que vem. Aqui cada tela tem o contorno do que vai
// aparecer: cards de número, linhas de tabela, colunas do quadro, grade da
// agenda. A pessoa já sabe o que está chegando, e o pulo quando o conteúdo
// entra é menor.
//
// Só `opacity` e `transform` (o brilho é um gradiente que anda em
// `background-position`), para não custar nada no celular.

export function Esqueleto({forma}: {forma: 'cards' | 'tabela' | 'kanban' | 'agenda' | 'painel'}) {
  if (forma === 'kanban') {
    return <div className="esq esq-kanban" aria-busy="true" aria-label="Carregando o quadro">
      {Array.from({length: 4}, (_, i) => <div className="esq-coluna" key={i}>
        <span className="esq-linha esq-titulo" />
        {Array.from({length: 3}, (_, j) => <span className="esq-card" key={j} />)}
      </div>)}
    </div>;
  }
  if (forma === 'agenda') {
    return <div className="esq esq-agenda" aria-busy="true" aria-label="Carregando a agenda">
      <div className="esq-agenda-lado">
        <span className="esq-linha esq-botao" />
        <span className="esq-bloco esq-mini" />
      </div>
      <div className="esq-agenda-grade">
        {Array.from({length: 7}, (_, i) => <div className="esq-agenda-col" key={i}>
          <span className="esq-linha esq-cabeca" />
          {Array.from({length: 4}, (_, j) => <span className="esq-faixa" key={j} style={{height: `${28 + ((i + j) % 3) * 22}px`}} />)}
        </div>)}
      </div>
    </div>;
  }
  if (forma === 'tabela') {
    return <div className="esq esq-tabela" aria-busy="true" aria-label="Carregando a lista">
      <span className="esq-linha esq-titulo" />
      {Array.from({length: 8}, (_, i) => <span className="esq-linha" key={i} />)}
    </div>;
  }
  if (forma === 'cards') {
    return <div className="esq esq-cards" aria-busy="true" aria-label="Carregando os números">
      {Array.from({length: 5}, (_, i) => <span className="esq-bloco esq-metric" key={i} />)}
      <span className="esq-bloco esq-grafico" />
      <span className="esq-bloco esq-grafico" />
    </div>;
  }
  return <div className="esq esq-painel" aria-busy="true" aria-label="Carregando">
    <span className="esq-linha esq-titulo" />
    <span className="esq-bloco esq-grande" />
  </div>;
}

/** O que cada tela mostra enquanto o código dela chega. */
export const FORMA_DA_TELA: Record<string, 'cards' | 'tabela' | 'kanban' | 'agenda' | 'painel'> = {
  dashboard: 'cards', metricas: 'cards', experiments: 'cards',
  pipeline: 'kanban',
  leads: 'tabela', compradores: 'tabela', finance: 'tabela', team: 'tabela',
  agenda: 'agenda',
};
