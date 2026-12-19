'use client';

// O modal do CRM. Um só, para todos.
//
// Existia um molde (.modal-overlay > .modal > header/body/footer) que cada
// tela remontava à mão, e bastava esquecer uma peça para o resultado sair
// errado — foi assim que "Meu perfil" abriu colado no topo, cortado, sem
// título nem botão de fechar, num monitor de 1920x940.
//
// A armadilha é conhecida: um item de flex centralizado que fica MAIOR que o
// container transborda para os dois lados, e a parte de cima vira inalcançável
// (não existe rolagem para trás do começo). Por isso aqui o container rola, o
// item é centrado por `margin:auto` em vez de `align-items:center`, e a altura
// tem teto. Quem rola é só o corpo; cabeçalho e rodapé ficam parados.
//
// No celular vira folha de baixo em tela cheia, que é onde o polegar alcança.

import {useEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';

type Props = {
  titulo: string;
  onFechar: () => void;
  children: ReactNode;
  /** Barra fixa no rodapé: os botões da ação. */
  rodape?: ReactNode;
  /** Envolve corpo e rodapé num form, para o Enter submeter. */
  onSubmit?: (e: React.FormEvent) => void;
  /** Mais largo, para formulário de duas colunas. */
  largo?: boolean;
  rotulo?: string;
};

export function Modal({titulo, onFechar, children, rodape, onSubmit, largo, rotulo}: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  /* O modal é montado em `.app`, e não onde foi escrito na árvore.
   *
   * Por que sair do lugar: a `.topbar` tem `backdrop-filter`, e qualquer
   * filtro, transform ou perspective faz `position:fixed` se ancorar NESSE
   * elemento em vez da janela. Foi o que prendeu "Meu perfil" dentro de um
   * cabeçalho de 60px, no topo da tela, cortado e sem o X.
   *
   * E por que `.app` e não `body`: a paleta inteira do CRM é declarada em
   * `.app` (--panel, --line, --input…). No body o modal saiu transparente,
   * com os campos sem borda — o mesmo tropeço que a tela de login já tinha
   * dado. `.app` resolve os dois: está fora do cabeçalho e dentro do tema.
   */
  const [alvo, setAlvo] = useState<HTMLElement | null>(null);
  useEffect(() => setAlvo(document.querySelector<HTMLElement>('.app') ?? document.body), []);

  /* `onFechar` chega como arrow function nova a cada render de quem usa o
     modal, e ela era a DEPENDÊNCIA do efeito de baixo. O efeito então
     rodava a cada tecla digitada — e uma das coisas que ele faz é mandar o
     foco para o primeiro elemento focalizável do modal, que é o X do
     cabeçalho. No iPhone isso fechava e reabria o teclado letra por letra e
     derrubava o que já tinha sido digitado. O efeito agora roda UMA vez; a
     função mais recente mora na referência. */
  const fechar = useRef(onFechar);
  fechar.current = onFechar;

  useEffect(() => {
    if (!alvo) return;
    const esc = (e: KeyboardEvent) => {if (e.key === 'Escape') {e.stopPropagation(); fechar.current();}};
    document.addEventListener('keydown', esc);
    // Trava a rolagem do fundo: no celular, rolar o modal arrastava a página
    // atrás dele e a pessoa perdia o lugar.
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    /* O foco entra no modal para o teclado não continuar na tela de trás —
       no PRIMEIRO CAMPO, e não no primeiro focalizável: em ordem de documento
       o X do cabeçalho vem antes de tudo, e abrir um formulário com o foco no
       botão de fechar faz o celular não abrir teclado nenhum. */
    const campo = caixa.current?.querySelector<HTMLElement>(
      'input:not([type="hidden"]):not(:disabled),select:not(:disabled),textarea:not(:disabled)');
    (campo ?? caixa.current?.querySelector<HTMLElement>('button'))?.focus({preventScroll: true});
    return () => {document.removeEventListener('keydown', esc); document.body.style.overflow = antes;};
  }, [alvo]);

  const miolo = <>
    <div className="m-corpo">{children}</div>
    {rodape ? <div className="m-rodape">{rodape}</div> : null}
  </>;

  if (!alvo) return null;

  return createPortal(
    <div className="m-fundo" onMouseDown={e => {if (e.target === e.currentTarget) onFechar();}}>
      <div className="m-caixa" ref={caixa} role="dialog" aria-modal="true" aria-label={rotulo || titulo} data-largo={largo ? '1' : undefined}>
        <div className="m-cabeca">
          <h2>{titulo}</h2>
          <button type="button" className="m-fechar" aria-label="Fechar" onClick={onFechar}><X size={19} /></button>
        </div>
        {onSubmit ? <form onSubmit={onSubmit} className="m-form">{miolo}</form> : miolo}
      </div>
    </div>,
    alvo,
  );
}
