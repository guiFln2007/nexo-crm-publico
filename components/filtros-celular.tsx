'use client';

// Os filtros, no celular, dentro de uma folha de baixo.
//
// Na Visão geral eram seis controles em duas colunas: 730px de altura antes do
// primeiro número aparecer. Em 390px isso é uma tela inteira de filtro para
// ver uma tela de resultado — e os controles só existem para quem vai mudar
// algum, que é a minoria das aberturas.
//
// Aqui o que fica na tela é uma linha: o recorte principal (a chave Operação |
// Meu, quando há) e um botão "Filtros" com o número de filtros ligados. O
// resto abre numa folha de baixo, com Limpar e Aplicar. Abaixo da linha, os
// filtros ativos aparecem como chips — é o que responde "por que esta tela
// está mostrando pouca coisa?" sem precisar abrir nada.
//
// O MESMO JSX dos controles é usado nos dois lugares: a folha recebe como
// `children` os campos que o desktop já desenha. Dois formulários separados
// divergiriam no primeiro filtro novo.

import {useEffect} from 'react';
import {Check, SlidersHorizontal, X} from 'lucide-react';

export type Chip = {id: string; texto: string; limpar: () => void};

/** O botão que abre a folha, com o contador de filtros ligados. */
export function BotaoFiltros({quantos, onAbrir}: {quantos: number; onAbrir: () => void}) {
  return <button type="button" className={`filtros-botao${quantos ? ' com-filtro' : ''}`}
    aria-haspopup="dialog" onClick={onAbrir}>
    <SlidersHorizontal size={18} />
    <span>Filtros</span>
    {quantos > 0 && <i aria-label={`${quantos} filtro(s) ativo(s)`}>{quantos}</i>}
  </button>;
}

/** Os filtros ligados, em miniatura, logo abaixo da linha. */
export function ChipsDeFiltro({chips}: {chips: Chip[]}) {
  if (!chips.length) return null;
  return <div className="filtros-chips">
    {chips.map(c => <button key={c.id} type="button" onClick={c.limpar}
      aria-label={`Tirar filtro ${c.texto}`}>{c.texto}<X size={13} /></button>)}
  </div>;
}

/**
 * A folha de baixo.
 *
 * Rola por dentro e tem o rodapé parado, pela mesma razão do modal do CRM:
 * conteúdo mais alto que a tela empurraria "Aplicar" para fora do alcance.
 */
export function FolhaDeFiltros({titulo, aberto, onFechar, onLimpar, children}: {
  titulo: string; aberto: boolean; onFechar: () => void; onLimpar: () => void; children: React.ReactNode;
}) {
  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => {if (e.key === 'Escape') {e.stopPropagation(); onFechar();}};
    document.addEventListener('keydown', esc);
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {document.removeEventListener('keydown', esc); document.body.style.overflow = antes;};
  }, [aberto, onFechar]);

  if (!aberto) return null;
  return <div className="folha-fundo" role="dialog" aria-modal="true" aria-label={titulo}>
    <button className="folha-saida" aria-label="Fechar filtros" onClick={onFechar} />
    <div className="folha">
      <header className="folha-cabeca">
        <strong>{titulo}</strong>
        <button className="icon-btn" aria-label="Fechar" onClick={onFechar}><X size={20} /></button>
      </header>
      <div className="folha-corpo">{children}</div>
      <footer className="folha-pe">
        <button type="button" className="btn" onClick={onLimpar}>Limpar</button>
        <button type="button" className="btn primary" onClick={onFechar}><Check size={16} />Aplicar</button>
      </footer>
    </div>
  </div>;
}
