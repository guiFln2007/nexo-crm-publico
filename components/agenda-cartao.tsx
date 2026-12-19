'use client';

// O cartão que abre quando se escolhe um horário na grade.
//
// Não é modal de tela cheia: é um cartão ancorado no bloco, como num
// calendário. A pessoa vê a grade atrás, com o bloco provisório já desenhado
// no horário escolhido, e o cartão só pergunta o que falta — até quando vai,
// se repete, e se é para liberar ou para bloquear.
//
// Nada é gravado antes do "Salvar". Fechar no X, no Esc ou clicando fora
// descarta o bloco provisório junto.

import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {AlertTriangle, CalendarCheck, Check, Lock, X} from 'lucide-react';
import {paraHora} from '@/lib/agenda-regras';
import {DURACAO_CALL} from '@/lib/agenda';

const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const DIAS_LONGOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const PASSO_HORA = 15;

const diaDaSemana = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const porExtenso = (d: string) =>
  `${DIAS_CURTOS[diaDaSemana(d)]}, ${Number(d.slice(8))} de ${MESES[Number(d.slice(5, 7)) - 1]}`;

/** As horas que o seletor oferece, de quinze em quinze minutos. */
const HORAS = Array.from({length: (24 * 60) / PASSO_HORA + 1}, (_, i) => i * PASSO_HORA);

/**
 * Os fins possíveis para um começo — INCLUINDO a madrugada do dia seguinte.
 *
 * Era `HORAS.filter(m => m > de)`, e esse filtro era o teto: começando às
 * 22:00, o seletor só oferecia até 24:00, então "22:00 às 03:00" não existia
 * na tela. Não havia mensagem de erro nenhuma — simplesmente não dava para
 * escolher.
 *
 * Agora o fim é contado A PARTIR do começo, de quinze em quinze minutos, até
 * dar uma volta no relógio. Quem passa de 24:00 é madrugada do dia seguinte,
 * e o minuto continua sendo um número crescente: quem lê `ate` sabe a duração
 * sem precisar adivinhar se houve volta.
 */
const finsPossiveis = (de: number) =>
  Array.from({length: (24 * 60) / PASSO_HORA}, (_, i) => de + (i + 1) * PASSO_HORA);

/** Como o fim é escrito: "03:00 do dia seguinte" quando passa da meia-noite. */
const rotuloDoFim = (m: number) =>
  m <= 24 * 60 ? paraHora(m) : `${paraHora(m - 24 * 60)} do dia seguinte`;

/** A faixa cobre o dia inteiro, de ponta a ponta? */
const ehODiaInteiro = (f: {de: number; ate: number}) => f.de === 0 && f.ate >= 24 * 60;

/** A faixa atravessa a meia-noite? */
const atravessaMeiaNoite = (de: number, ate: number) => ate > 24 * 60 && de < 24 * 60;

/**
 * A faixa é mais curta que uma call?
 *
 * Faixa curta não rende horário nenhum para o SDR — a call tem de caber
 * INTEIRA —, e esse é o tipo de erro que não dá erro: o closer vê o bloco azul
 * na agenda dele, acha que liberou, e do outro lado não aparece nada. Em 02/12
 * foi meia hora numa quarta às 22:00 que custou a tarde de todo mundo.
 */
const curtaDemais = (de: number, ate: number) => ate - de < DURACAO_CALL;

/**
 * A rolagem da grade fecha o cartão — menos a que o PRÓPRIO CLIQUE provocou.
 *
 * O cartão é ancorado no retângulo do quadrinho clicado, então rolar a grade
 * deixa a âncora velha e fechar é o certo. O problema é que clicar num botão
 * FOCA o botão, e o navegador rola a caixa para trazer o foco inteiro para
 * dentro dela: numa tela larga, com a grade alta, esse empurrãozinho de alguns
 * pixels chegava DEPOIS de o cartão montar e o fechava na hora. Para quem
 * clicava, o cartão simplesmente não abria.
 *
 * Medido em 1920x947 na visão Dia, que é o monitor do dono: pointerdown,
 * pointerup, cartão ENTROU, click, grade rolou, cartão SAIU.
 *
 * Então duas guardas, as duas necessárias:
 *
 *   - UMA CARÊNCIA curta depois de abrir. A rolagem do foco acontece no mesmo
 *     gesto do clique; nenhuma pessoa rola a grade de propósito em 350 ms.
 *   - UM MÍNIMO de deslocamento. Rolagem de um ou dois pixels é acomodação do
 *     navegador, não intenção de quem olha.
 *
 * O que continua valendo: rolar a grade de verdade fecha o cartão.
 */
export function aoRolarAGrade(fechar: () => void) {
  const grade = document.querySelector('.cal-grade');
  if (!grade) return () => {};
  let base = grade.scrollTop;
  const abertoEm = Date.now();
  const ouvinte = () => {
    if (Date.now() - abertoEm < 350) { base = grade.scrollTop; return; }
    if (Math.abs(grade.scrollTop - base) < 6) return;
    fechar();
  };
  grade.addEventListener('scroll', ouvinte);
  return () => grade.removeEventListener('scroll', ouvinte);
}

/**
 * Até onde o gesto alcança.
 *
 * `todos` é o que faltava, e é o alcance mais usado desde que o closer passou
 * a nascer com 24h nos sete dias: a primeira coisa que ele quer é tirar a
 * madrugada, ou o horário do almoço, de TODO DIA. Sem ele era repetir o mesmo
 * gesto sete vezes, uma por coluna da semana — e quem para no quinto dia fica
 * com uma agenda que ele acha que fechou e que continua aberta no sábado.
 */
export type Repeticao = 'nao' | 'semana' | 'uteis' | 'todos';

export type PedidoCartao = {
  dia: string; de: number; ate: number;
  /** `false` quando o clique caiu num horário já liberado. */
  ligar: boolean;
  faixa?: {de: number; ate: number};
  caixa: {left: number; top: number; width: number; height: number};
  closer: string;
};

export function CartaoHorario({pedido, repeticao, setRepeticao, onFechar, onSalvar, onRemover}: {
  pedido: PedidoCartao;
  repeticao: Repeticao;
  setRepeticao: (v: Repeticao) => void;
  onFechar: () => void;
  onSalvar: (dados: {de: number; ate: number; bloquear: boolean}) => void;
  onRemover: (dados: {de: number; ate: number}) => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({left: pedido.caixa.left, top: pedido.caixa.top});
  const [aba, setAba] = useState<'liberar' | 'bloquear'>('liberar');
  const [de, setDe] = useState(pedido.de);
  const [ate, setAte] = useState(pedido.ate);
  /* A remoção que alcança mais do que o quadrinho clicado passa por uma
     pergunta. Tirar meia hora de um dia se desfaz no toast; apagar a faixa
     inteira, ou a regra que se repete toda semana, some com horas de agenda
     de uma vez — e quem clicou pode nem ter percebido o alcance. */
  const [confirmar, setConfirmar] = useState<{de: number; ate: number} | null>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {if (e.key === 'Escape') {e.stopPropagation(); onFechar();}};
    const fora = (e: MouseEvent) => {if (caixa.current && !caixa.current.contains(e.target as Node)) onFechar();};
    /* Só a rolagem DA GRADE fecha: é ela que move o quadrinho de baixo. A
       rolagem da página (que o próprio clique num botão provoca no celular)
       fechava o cartão antes do clique chegar. */
    document.addEventListener('keydown', esc);
    document.addEventListener('mousedown', fora);
    const pararDeOuvirARolagem = aoRolarAGrade(() => onFechar());
    return () => {
      document.removeEventListener('keydown', esc);
      document.removeEventListener('mousedown', fora);
      pararDeOuvirARolagem();
    };
  }, [onFechar]);

  /* Encostado no bloco, sem sair pela direita nem por baixo. No celular o CSS
     o transforma em folha de baixo e ignora estas coordenadas. */
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const margem = 10;
    let left = pedido.caixa.left + pedido.caixa.width + 10;
    if (left + r.width > window.innerWidth - margem) left = Math.max(margem, pedido.caixa.left - r.width - 10);
    let top = pedido.caixa.top - 8;
    if (top + r.height > window.innerHeight - margem) top = Math.max(margem, window.innerHeight - r.height - margem);
    setPos({left, top});
  }, [pedido]);

  const semana = diaDaSemana(pedido.dia);
  const faixaToda = pedido.faixa && (pedido.faixa.de !== pedido.de || pedido.faixa.ate !== pedido.ate)
    ? pedido.faixa : null;

  // --- horário já liberado: o cartão é de detalhes, com remover ------------
  if (!pedido.ligar) {
    return <div className="cal-cartao" ref={caixa} style={{left: pos.left, top: pos.top}} role="dialog" aria-label="Horário disponível">
      <header className="cal-cartao-topo">
        <span className="cal-cartao-tipo"><CalendarCheck size={15} />Disponível para call</span>
        <button className="icon-btn" aria-label="Fechar" onClick={onFechar}><X size={18} /></button>
      </header>
      <div className="cal-cartao-corpo">
        <p className="cal-cartao-quando">{porExtenso(pedido.dia)}<b>{paraHora(pedido.de)} – {paraHora(pedido.ate)}</b></p>
        <p className="cal-cartao-quem">{pedido.closer}</p>
        <Alcance repeticao={repeticao} setRepeticao={setRepeticao} semana={semana} />
      </div>
      <footer className="cal-cartao-pe">
        {confirmar
          ? <div className="cal-cartao-confirma" role="alertdialog" aria-label="Confirmar remoção">
            <p className="cal-confirma-titulo">
              <AlertTriangle size={15} />
              Remover {paraHora(confirmar.de)} – {paraHora(confirmar.ate)}?
            </p>
            <p className="cal-cartao-nota">{alcanceDaRemocao(repeticao, pedido.dia, semana)}</p>
            <div className="cal-confirma-botoes">
              <button type="button" className="btn" onClick={() => setConfirmar(null)}>Cancelar</button>
              <button type="button" className="btn perigo" autoFocus
                onClick={() => {const f = confirmar; setConfirmar(null); onRemover(f);}}>Remover mesmo</button>
            </div>
          </div>
          : <>
            <button type="button" className="btn perigo"
              onClick={() => {
                const f = {de: pedido.de, ate: pedido.ate};
                /* Meia hora solta, sem repetição, sai direto: o toast que
                   aparece em seguida traz o Desfazer. */
                if (repeticao === 'nao') onRemover(f); else setConfirmar(f);
              }}>
              Remover {paraHora(pedido.de)} – {paraHora(pedido.ate)}
            </button>
            {/* O DIA INTEIRO tem nome próprio. Desde que o closer passou a nascer
                com 00:00–24:00 nos sete dias, "remover a faixa toda 00:00 – 24:00"
                é o gesto de fechar o dia — e ler a faixa para descobrir isso é
                trabalho que o botão pode poupar. */}
            {faixaToda && <button type="button" className="btn" onClick={() => setConfirmar(faixaToda)}>
              {ehODiaInteiro(faixaToda)
                ? 'Remover o dia inteiro (00:00 – 24:00)'
                : `Remover a faixa toda ${paraHora(faixaToda.de)} – ${paraHora(faixaToda.ate)}`}
            </button>}
          </>}
      </footer>
    </div>;
  }

  // --- horário livre: liberar ou bloquear ----------------------------------
  return <div className="cal-cartao" ref={caixa} style={{left: pos.left, top: pos.top}} role="dialog" aria-label="Novo horário">
    <header className="cal-cartao-topo">
      <span className="cal-cartao-tipo">
        {aba === 'liberar' ? <><CalendarCheck size={15} />Disponível para call</> : <><Lock size={15} />Bloquear este horário</>}
      </span>
      <button className="icon-btn" aria-label="Fechar" onClick={onFechar}><X size={18} /></button>
    </header>

    <div className="cal-cartao-abas" role="tablist">
      <button role="tab" aria-selected={aba === 'liberar'} className={aba === 'liberar' ? 'ativa' : ''}
        onClick={() => setAba('liberar')}>Liberar horário</button>
      <button role="tab" aria-selected={aba === 'bloquear'} className={aba === 'bloquear' ? 'ativa' : ''}
        onClick={() => setAba('bloquear')}>Bloquear</button>
    </div>

    <div className="cal-cartao-corpo">
      <div className="cal-pilulas">
        <span className="cal-pilula">{porExtenso(pedido.dia)}</span>
        <label className="cal-pilula editavel">
          <span className="sr-only">Começa às</span>
          <select value={de} onChange={e => {
            const v = Number(e.target.value);
            /* A DURAÇÃO é o que se preserva ao mudar o começo: quem tinha
               "20:00 às 23:00" e troca para 22:00 quer três horas, não quer o
               fim recuado para a frente do começo. */
            setAte(v + Math.max(PASSO_HORA, Math.min(ate - de, 24 * 60)));
            setDe(v);
          }}>
            {HORAS.slice(0, -1).map(m => <option key={m} value={m}>{paraHora(m)}</option>)}
          </select>
        </label>
        <span className="cal-ate">até</span>
        <label className="cal-pilula editavel">
          <span className="sr-only">Termina às</span>
          <select value={ate} onChange={e => setAte(Number(e.target.value))}>
            {finsPossiveis(de).map(m => <option key={m} value={m}>{rotuloDoFim(m)}</option>)}
          </select>
        </label>
      </div>

      {/* Atravessar a meia-noite é o único caso em que o horário escolhido
          aparece em DUAS colunas da grade. Dizer isso aqui evita o susto de
          salvar "22:00 às 03:00" numa terça e ver metade na quarta. */}
      {atravessaMeiaNoite(de, ate) && <p className="cal-cartao-nota">
        Atravessa a meia-noite: fica {paraHora(de)}–24:00 em {porExtenso(pedido.dia)} e
        00:00–{paraHora(ate - 24 * 60)} no dia seguinte.
      </p>}

      {/* O AVISO DA FAIXA CURTA, com a saída ao lado. Dizer "não vai funcionar"
          e deixar a pessoa resolver sozinha seria metade do conserto. */}
      {aba === 'liberar' && curtaDemais(de, ate) && <div className="cal-cartao-curto" role="alert">
        <AlertTriangle size={15} />
        <span>
          Esse horário tem {ate - de} min e a call dura {DURACAO_CALL} min: o SDR não vai
          conseguir marcar nele.
        </span>
        <button type="button" className="btn" onClick={() => setAte(de + DURACAO_CALL)}>
          Estender até {rotuloDoFim(de + DURACAO_CALL)}
        </button>
      </div>}

      {aba === 'liberar' && <Alcance repeticao={repeticao} setRepeticao={setRepeticao} semana={semana} />}
      {aba === 'bloquear' && <p className="cal-cartao-nota">O bloqueio vale só em {porExtenso(pedido.dia)} e tira este horário da lista de quem marca call.</p>}
      <p className="cal-cartao-quem">{pedido.closer}</p>
    </div>

    <footer className="cal-cartao-pe">
      <button type="button" className="btn primary" onClick={() => onSalvar({de, ate, bloquear: aba === 'bloquear'})}>
        <Check size={15} />Salvar
      </button>
    </footer>
  </div>;
}

/** Até onde a remoção chega, em português, para a pessoa ler antes de aceitar. */
function alcanceDaRemocao(repeticao: Repeticao, dia: string, semana: number) {
  if (repeticao === 'semana') return `Sai de toda ${DIAS_LONGOS[semana]}, desta em diante — não só deste dia.`;
  if (repeticao === 'uteis') return 'Sai de segunda a sexta, desta semana em diante — não só deste dia.';
  if (repeticao === 'todos') return 'Sai de TODOS os dias da semana, desta em diante — inclusive sábado e domingo.';
  return `Sai só de ${porExtenso(dia)}.`;
}

/** O seletor de repetição, igual nos dois cartões. */
function Alcance({repeticao, setRepeticao, semana}: {repeticao: Repeticao; setRepeticao: (v: Repeticao) => void; semana: number}) {
  return <label className="cal-cartao-campo">
    <span>Repetição</span>
    <div className="select-wrap">
      <select value={repeticao} onChange={e => setRepeticao(e.target.value as Repeticao)} aria-label="Repetição">
        <option value="nao">Não se repete</option>
        <option value="semana">Toda semana {semana === 0 || semana === 6 ? 'no' : 'na'} {DIAS_LONGOS[semana]}</option>
        <option value="uteis">Todo dia útil (seg a sex)</option>
        <option value="todos">Todo dia (dom a sáb)</option>
      </select>
    </div>
  </label>;
}
