'use client';

// Confirmar a call que o SDR acabou de escolher na grade.
//
// O caminho antigo abria o modal de agendamento inteiro: outra grade semanal
// de horários dentro dele (que ainda piscava "buscando os horários…"), um
// bloco dizendo "call marcada para tal hora, trocar" e um parágrafo
// explicando como o título é gerado. Tudo isso para confirmar algo que já
// tinha sido decidido no clique anterior.
//
// Aqui fica só o que falta responder: com quem é, quando, qual lead e qual a
// pauta. Para trocar o horário, fecha e clica em outra pílula — a grade está
// logo atrás.
//
// NO CELULAR ELE É UMA FOLHA DE BAIXO, e isso muda três coisas: não se ancora
// na pílula, sobe acima do teclado e decide no DEDO. Ver `tocar` lá embaixo —
// é o conserto de 30/11, quando o SDR não conseguia escolher lead nenhum no
// iPhone: a linha piscava e "Agendar call" seguia dizendo que faltava o lead.

import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Clock, Plus, Search, X} from 'lucide-react';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

import {aoRolarAGrade} from './agenda-cartao';

export type LeadParaCall = {id: string; nome: string; contato: string};

export type PedidoDeCall = {
  closerId: string;
  closerNome: string;
  /** Instante ISO do começo. */
  start: string;
  duracao: number;
  caixa: {left: number; top: number; width: number; height: number};
};

const doisDigitos = (n: number) => String(n).padStart(2, '0');

/* O mesmo corte do CSS (`@media(max-width:900px)`), onde o cartão deixa de ser
   popover ancorado na pílula e passa a ser folha de baixo. As duas coisas
   precisam concordar: posicionar como popover o que o CSS desenha como folha
   é o que fazia o cartão aparecer no meio da tela no iPhone. */
const ehCelular = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;

/** "Qua, 25 nov · 16:00 - 17:00", já em Brasília. */
function quando(start: string, duracao: number) {
  const inicio = new Date(Date.parse(start) - 3 * 3_600_000);
  const fim = new Date(Date.parse(start) + duracao * 60_000 - 3 * 3_600_000);
  const hora = (d: Date) => `${doisDigitos(d.getUTCHours())}:${doisDigitos(d.getUTCMinutes())}`;
  return `${DIAS[inicio.getUTCDay()]}, ${inicio.getUTCDate()} ${MESES[inicio.getUTCMonth()]} · ${hora(inicio)} - ${hora(fim)}`;
}

const iniciais = (nome: string) => nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase();

/**
 * Mata o `click` que o navegador sintetiza depois de um toque atendido.
 *
 * O guarda que cada botão tem só protege a si mesmo, e o problema é maior:
 * quando a ação FECHA o cartão, o clique fantasma chega num cartão que não
 * existe mais e o navegador o entrega a quem passou a ocupar aquele ponto da
 * tela — que ali é a grade da Agenda. Tocar em "Agendar call" marcava a call
 * e, no mesmo gesto, abria a ficha do lead que ficou embaixo do dedo.
 *
 * O ouvinte é de CAPTURA, no documento, e morre no primeiro clique ou em
 * 400 ms — o que vier antes. O fantasma chega em dezenas de milissegundos; um
 * clique de verdade depois disso não é o mesmo gesto.
 */
function engolirCliqueFantasma() {
  if (typeof document === "undefined") return;
  const matar = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    limpar();
  };
  const limpar = () => {
    clearTimeout(prazo);
    document.removeEventListener("click", matar, true);
  };
  const prazo = setTimeout(limpar, 400);
  document.addEventListener("click", matar, true);
}

export function CartaoConfirmarCall({pedido, leads, cor, salvando, leadInicial, onCancelar, onNovoLead, onConfirmar}: {
  pedido: PedidoDeCall;
  leads: LeadParaCall[];
  cor: number;
  salvando: boolean;
  /* O lead que o SDR acabou de cadastrar pelo "+ Novo lead" daqui de dentro.
     O cartão desaparece enquanto o cadastro está aberto e volta do zero — sem
     isto ele voltava com a busca vazia, e a promessa de "não precisa achar o
     horário de novo" parava no meio do caminho. */
  leadInicial?: string;
  onCancelar: () => void;
  onNovoLead: () => void;
  onConfirmar: (dados: {dealId: string; notes: string}) => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [celular] = useState(ehCelular);
  const [pos, setPos] = useState<{left: number; top: number} | null>(
    () => (celular ? null : {left: pedido.caixa.left, top: pedido.caixa.top}));
  const [busca, setBusca] = useState('');
  const [dealId, setDealId] = useState(leadInicial ?? '');
  const [notes, setNotes] = useState('');
  const [erro, setErro] = useState('');
  /** Quanto do fundo da tela o teclado do celular está cobrindo. */
  const [teclado, setTeclado] = useState(0);

  /* `onCancelar` chega como arrow function nova a cada render da Agenda, e era
     a DEPENDÊNCIA deste efeito: o relógio da grade, ou qualquer render do pai,
     religava os ouvintes no meio do gesto do dedo. Fica na referência, e o
     efeito roda uma vez. */
  const cancelar = useRef(onCancelar);
  cancelar.current = onCancelar;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {if (e.key === 'Escape') {e.stopPropagation(); cancelar.current();}};
    /* `pointerdown`, e não `mousedown`. No celular o mousedown é SINTETIZADO
       depois de o dedo levantar, na posição de então: com o teclado fechando
       (ou a folha subindo) ele cai fora do cartão, e o próprio toque na lista
       fechava o cartão. O pointerdown chega no instante do toque. */
    const fora = (e: Event) => {if (caixa.current && !caixa.current.contains(e.target as Node)) cancelar.current();};
    document.addEventListener('keydown', esc);
    document.addEventListener('pointerdown', fora);
    /* Rolar a grade só fecha o cartão quando ele está ANCORADO nela. Como folha
       de baixo ele não aponta para nenhuma pílula — e no iPhone quem rola a
       grade é o próprio teclado abrindo.

       A rolagem que o próprio clique provoca não conta: ver `aoRolarAGrade`
       em `agenda-cartao.tsx`, que é onde essa armadilha está explicada. */
    const pararDeOuvirARolagem = celular ? () => {} : aoRolarAGrade(() => cancelar.current());
    return () => {
      document.removeEventListener('keydown', esc);
      document.removeEventListener('pointerdown', fora);
      pararDeOuvirARolagem();
    };
  }, [celular]);

  /* A folha tem de subir ACIMA do teclado.
     `position: fixed` no iOS se ancora na janela de LAYOUT, que não encolhe
     quando o teclado abre: a folha fica atrás dele, e a barra de acessórios do
     teclado come os botões Cancelar e Agendar. A `visualViewport` é a única que
     sabe quanto sobrou de tela; a diferença vira o `--teclado`, que o CSS soma
     ao `bottom` e desconta da altura máxima. */
  useEffect(() => {
    const vv = typeof window === 'undefined' ? null : window.visualViewport;
    if (!vv) return;
    const medir = () => setTeclado(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    medir();
    vv.addEventListener('resize', medir);
    vv.addEventListener('scroll', medir);
    return () => {vv.removeEventListener('resize', medir); vv.removeEventListener('scroll', medir);};
  }, []);

  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el || celular) return;
    const r = el.getBoundingClientRect();
    const margem = 10;
    let left = pedido.caixa.left + pedido.caixa.width + 10;
    if (left + r.width > window.innerWidth - margem) left = Math.max(margem, pedido.caixa.left - r.width - 10);
    let top = pedido.caixa.top - 8;
    if (top + r.height > window.innerHeight - margem) top = Math.max(margem, window.innerHeight - r.height - margem);
    setPos({left, top});
  }, [pedido, celular]);

  /* ---- POR QUE O TOQUE NÃO PODE ESPERAR O `click` ----------------------
     No iPhone o dedo encosta na linha do lead com o teclado aberto: o campo de
     busca perde o foco, o teclado fecha, a folha muda de lugar — e o alvo
     debaixo do dedo no fim do gesto não é mais o mesmo. O WebKit então não
     dispara `click` nenhum. A linha piscava (o `:active` pega no toque) e
     "Agendar call" seguia dizendo "Escolha o lead da call.".

     O toque decide no `pointerup`, que para o dedo é SEMPRE entregue no mesmo
     elemento do `pointerdown` (captura implícita do ponteiro) — não importa o
     que a tela fez no meio. O `pointerdown` leva `preventDefault` para segurar
     o blur, que é quem move a folha.

     Três cuidados:
     - arrastar para ROLAR a lista não escolhe nada: acima de 10px o gesto não
       conta;
     - mouse fica fora disto e segue pelo `click`, que é o caminho do teclado
       (Enter e espaço) e o único que a leitora de tela dispara;
     - depois de um toque atendido, o `click` que o navegador ainda sintetiza é
       engolido por 700ms, SEJA QUAL FOR o botão em que ele caia. Não dá para
       exigir que seja o mesmo: a ação troca o conteúdo do cartão no mesmo
       quadro, e o clique fantasma cai em quem passou a ocupar aquele ponto da
       tela — tocar o X para tirar o lead reescolhia, na hora, o lead que
       estava debaixo do dedo. Quem SÓ marca a hora é o `pointerup` do dedo;
       clique de mouse não marca nada, senão o clique seguinte do SDR no
       desktop (escolher o lead e depois Agendar) seria descartado como eco. */
  const gesto = useRef<{x: number; y: number; id: number} | null>(null);
  const tocadoEm = useRef(0);

  const agir = useCallback((acao: () => void, porToque = false) => {
    /* O foco sai do campo por nossa conta, DEPOIS de a escolha estar gravada. */
    const ativo = document.activeElement;
    if (ativo instanceof HTMLElement) ativo.blur();
    if (porToque) engolirCliqueFantasma();
    acao();
  }, []);

  /** Os três manipuladores de cada botão do cartão. */
  const tocar = useCallback((acao: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      gesto.current = {x: e.clientX, y: e.clientY, id: e.pointerId};
      e.preventDefault();
    },
    onPointerUp: (e: React.PointerEvent) => {
      const inicio = gesto.current;
      gesto.current = null;
      if (e.pointerType === 'mouse' || !inicio || inicio.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) > 10) return;
      tocadoEm.current = Date.now();
      agir(acao, true);
    },
    onClick: () => {if (Date.now() - tocadoEm.current > 700) agir(acao);},
  }), [agir]);

  /* A busca olha nome e contato, porque é por aí que o SDR lembra de quem é:
     "o Rafael do Instagram", "aquele do 11 98…". */
  const achados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const lista = q ? leads.filter((l) => `${l.nome} ${l.contato}`.toLowerCase().includes(q)) : leads;
    return lista.slice(0, 8);
  }, [busca, leads]);
  const escolhido = leads.find((l) => l.id === dealId);

  return <div className="cal-confirmar" ref={caixa} data-folha={celular ? '1' : undefined}
    style={{...(pos ?? {}), '--teclado': `${teclado}px`} as React.CSSProperties}
    role="dialog" aria-label="Confirmar call">
    <header className="cal-cartao-topo">
      <span className="cal-cartao-tipo">Confirmar call</span>
      <button className="icon-btn" aria-label="Fechar" {...tocar(() => cancelar.current())}><X size={18} /></button>
    </header>

    <div className="cal-confirmar-corpo">
      <p className="cal-confirmar-linha">
        <i className="cal-confirmar-avatar" style={{background: `var(--closer-${cor})`}}>{iniciais(pedido.closerNome)}</i>
        <b>{pedido.closerNome}</b>
      </p>
      <p className="cal-confirmar-linha"><Clock size={15} />{quando(pedido.start, pedido.duracao)}</p>

      <div className="cal-cartao-campo">
        <span>Lead</span>
        {escolhido
          ? <span className="cal-lead-escolhido" data-escolhido={escolhido.id}>
            <span><b>{escolhido.nome}</b><small>{escolhido.contato}</small></span>
            <button type="button" className="cal-lead-tirar" aria-label={`Tirar ${escolhido.nome} da call`}
              title="Escolher outro lead"
              {...tocar(() => {setDealId(''); setBusca('');})}><X size={14} /></button>
          </span>
          : <>
            <span className="cal-busca">
              <Search size={15} />
              {/* `autoFocus` só fora do celular: no iPhone ele abre o teclado
                  junto com a folha, e era o teclado abrindo que empurrava o
                  cartão e engolia o primeiro toque na lista. */}
              <input value={busca} onChange={(e) => {setBusca(e.target.value); setErro('');}}
                placeholder="Nome, e-mail ou telefone" aria-label="Buscar lead" autoFocus={!celular} />
            </span>
            <div className="cal-lead-lista">
              {achados.map((l) => <button type="button" key={l.id} data-lead={l.id}
                {...tocar(() => {setDealId(l.id); setErro('');})}>
                <b>{l.nome}</b><small>{l.contato}</small>
              </button>)}
              {!achados.length && <p className="cal-lead-vazio">
                {leads.length ? 'Nenhum lead com esse nome.' : 'Você ainda não tem leads.'}
              </p>}
              <button type="button" className="cal-lead-novo" {...tocar(onNovoLead)}><Plus size={14} />Novo lead</button>
            </div>
          </>}
      </div>

      <label className="cal-cartao-campo">
        <span>Pauta <small>(opcional)</small></span>
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)}
          placeholder="O que essa conversa precisa resolver" />
      </label>
      {erro && <p className="cal-confirmar-erro" role="alert">{erro}</p>}
    </div>

    <footer className="cal-cartao-pe cal-confirmar-pe">
      <button type="button" className="btn" disabled={salvando}
        {...tocar(() => cancelar.current())}>Cancelar</button>
      <button type="button" className="btn primary" disabled={salvando}
        {...tocar(() => {
          if (!dealId) {setErro('Escolha o lead da call.'); return;}
          onConfirmar({dealId, notes});
        })}>{salvando ? 'Agendando…' : 'Agendar call'}</button>
    </footer>
  </div>;
}
