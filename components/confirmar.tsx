'use client';

// A pergunta "tem certeza?", feita pelo CRM e não pelo navegador.
//
// O `window.confirm` abre uma caixa do Chrome com o endereço do site no topo
// — "nexo-crm.nexoborba.workers.dev diz" —, trava a página inteira enquanto
// está aberta, não aceita cor nem tipografia, e no celular aparece colada no
// topo da tela, longe do dedo. Para uma ação destrutiva isso é o pior lugar
// possível: a pessoa lê um aviso que parece do sistema operacional e clica em
// OK no reflexo.
//
// Aqui a pergunta tem o nome de quem vai ser excluído no título, diz o que
// acontece depois, e o botão perigoso é vermelho e não é o primeiro da ordem
// de tabulação — quem aperta Enter sem ler, cancela.

import {useEffect, useRef, useState} from 'react';
import {AlertTriangle} from 'lucide-react';

export type Pergunta = {
  titulo: string;
  texto?: string;
  /** O rótulo do botão que confirma. */
  acao: string;
  /** Vermelho quando a ação destrói algo. */
  perigo?: boolean;
};

export function useConfirmacao() {
  const [pergunta, setPergunta] = useState<(Pergunta & {responder: (sim: boolean) => void}) | null>(null);

  /** `await confirmar({...})` devolve true quando a pessoa confirma. */
  const confirmar = (p: Pergunta) => new Promise<boolean>((responder) => setPergunta({...p, responder}));

  const dialogo = pergunta
    ? <CaixaDeConfirmacao {...pergunta} onResposta={(sim) => {pergunta.responder(sim); setPergunta(null);}} />
    : null;

  return {confirmar, dialogo};
}

function CaixaDeConfirmacao({titulo, texto, acao, perigo, onResposta}: Pergunta & {onResposta: (sim: boolean) => void}) {
  const caixa = useRef<HTMLDivElement>(null);
  const cancelar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    /* O foco vai para CANCELAR, de propósito: quem aperta Enter sem ler sai
       sem destruir nada. */
    cancelar.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {e.stopPropagation(); onResposta(false);}
      if (e.key === 'Tab' && caixa.current) {
        // Prende o foco dentro da caixa enquanto ela está aberta.
        const focaveis = caixa.current.querySelectorAll<HTMLElement>('button');
        if (!focaveis.length) return;
        const primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
        if (e.shiftKey && document.activeElement === primeiro) {e.preventDefault(); ultimo.focus();}
        else if (!e.shiftKey && document.activeElement === ultimo) {e.preventDefault(); primeiro.focus();}
      }
    };
    document.addEventListener('keydown', tecla, true);
    return () => document.removeEventListener('keydown', tecla, true);
  }, [onResposta]);

  return <div className="confirmar-fundo" onMouseDown={e => {if (e.target === e.currentTarget) onResposta(false);}}>
    <div className="confirmar-caixa" ref={caixa} role="alertdialog" aria-modal="true" aria-label={titulo}>
      <div className="confirmar-topo">
        {perigo && <span className="confirmar-icone"><AlertTriangle size={19} /></span>}
        <div>
          <h2>{titulo}</h2>
          {!!texto && <p>{texto}</p>}
        </div>
      </div>
      <div className="confirmar-pe">
        <button type="button" className="btn" ref={cancelar} onClick={() => onResposta(false)}>Cancelar</button>
        <button type="button" className={`btn ${perigo ? 'perigo' : 'primary'}`} onClick={() => onResposta(true)}>{acao}</button>
      </div>
    </div>
  </div>;
}
