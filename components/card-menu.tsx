'use client';

// O menu dos três pontinhos do card do pipeline.
//
// Os pontinhos existiam, mas eram um ícone DENTRO do botão do card: clicar
// neles abria a ficha do lead, igual a clicar em qualquer outro lugar. Um
// botão desenhado que não faz o que promete é pior do que não ter botão.
//
// Agora é um botão de verdade, irmão do card e não filho dele, com um menu
// ancorado. Dois cuidados que não são óbvios:
//
//   - o clique precisa parar aqui (`stopPropagation`), senão sobe para o card
//     e abre a ficha por baixo do menu;
//   - o `pointerdown` TAMBÉM precisa parar, porque é nele que o arrasto do
//     kanban começa — sem isso, abrir o menu iniciava um arrasto do card.

import {useEffect, useRef, useState} from 'react';
import {CalendarCheck, CalendarPlus, MoreHorizontal, MoveRight, Trash2, UserRound, UserX} from 'lucide-react';
import {STAGES, type Deal, type Stage} from '@/lib/crm';

export function MenuDoCard({deal, nome, onAbrir, onAgendar, onMover, onNoShow, onRemarcar, onExcluir}: {
  deal: Deal;
  nome: string;
  onAbrir: () => void;
  onAgendar: () => void;
  onMover: (etapa: Stage) => void;
  /** Só vem quando o lead tem call agendada: é o caminho do no-show no celular. */
  onNoShow?: () => void;
  /** Só vem para o lead que está na coluna No-show. */
  onRemarcar?: () => void;
  onExcluir: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [movendo, setMovendo] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  /* O menu abre para cima quando o card está no fim da coluna: aberto para
     baixo, ele ficaria cortado pela rolagem do kanban. */
  const [praCima, setPraCima] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (caixa.current?.contains(e.target as Node) || botao.current?.contains(e.target as Node)) return;
      setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {if (e.key === 'Escape') {e.stopPropagation(); setAberto(false);}};
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc);};
  }, [aberto]);

  useEffect(() => {if (!aberto) setMovendo(false);}, [aberto]);

  const parar = (e: React.SyntheticEvent) => {e.stopPropagation(); e.preventDefault();};
  const escolher = (fn: () => void) => (e: React.MouseEvent) => {parar(e); setAberto(false); fn();};

  return <div className="card-menu">
    <button ref={botao} type="button" className="icon-btn card-menu-botao"
      aria-label={`Ações de ${nome}`} aria-haspopup="menu" aria-expanded={aberto}
      onPointerDown={parar}
      onClick={e => {
        parar(e);
        const r = botao.current?.getBoundingClientRect();
        setPraCima(!!r && window.innerHeight - r.bottom < 220);
        setAberto(v => !v);
      }}>
      <MoreHorizontal size={16} />
    </button>

    {aberto && <div ref={caixa} className={`card-menu-lista${praCima ? ' pra-cima' : ''}`} role="menu"
      onPointerDown={e => e.stopPropagation()}>
      {!movendo ? <>
        <button type="button" role="menuitem" onClick={escolher(onAbrir)}><UserRound size={15} />Abrir ficha do lead</button>
        <button type="button" role="menuitem" onClick={escolher(onAgendar)}><CalendarPlus size={15} />Agendar call</button>
        {/* No celular o card não mostra os botões de baixo: este item é o
            caminho do no-show ali, e por isso ele fica ANTES de "Mover para"
            — quem abre o menu com a call furada quer este, não a lista de
            etapas. */}
        {/* REMARCAR vem PRIMEIRO e em verde no lead que furou: no celular este
            menu e o atalho, e remarcar e a unica acao desta coluna que
            devolve a venda. */}
        {onRemarcar && <button type="button" role="menuitem" className="menu-remarcar" onClick={escolher(onRemarcar)}><CalendarCheck size={15} />Remarcar call</button>}
        {onNoShow && <button type="button" role="menuitem" onClick={escolher(onNoShow)}><UserX size={15} />Marcar no-show</button>}
        <button type="button" role="menuitem" onClick={e => {parar(e); setMovendo(true);}}><MoveRight size={15} />Mover para…</button>
        <button type="button" role="menuitem" className="perigo" onClick={escolher(onExcluir)}><Trash2 size={15} />Excluir</button>
      </> : <>
        <span className="card-menu-titulo">Mover para</span>
        {STAGES.filter(s => s.id !== deal.stage).map(s =>
          <button key={s.id} type="button" role="menuitem" onClick={escolher(() => onMover(s.id as Stage))}>
            <i style={{background: s.color}} />{s.name}
          </button>)}
      </>}
    </div>}
  </div>;
}
