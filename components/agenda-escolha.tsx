'use client';

// De quem é a agenda que o SDR vai abrir.
//
// Antes a Agenda do SDR abria mostrando TODOS os closers ao mesmo tempo, com
// uma lista de caixas de seleção. Na prática ele via uma grade vazia e uma
// lista de nomes desmarcados — e o resumo dizendo "151,5 h liberadas" que não
// apareciam em lugar nenhum. Quem marca call não quer o cruzamento de quatro
// agendas: quer a de uma pessoa, para encaixar uma conversa.
//
// Então a primeira tela é a escolha. Cada card responde o que decide a
// escolha: quando essa pessoa tem o próximo buraco, e quanto ela abriu na
// semana. Depois de escolher, a agenda é a dela — e "Trocar closer" fica à
// vista o tempo todo.

import { useState } from 'react';
import { CalendarClock, Clock, Users } from 'lucide-react';
import { minutos } from '@/lib/agenda-regras';

type Faixa = { inicio: string; fim: string };
type Closer = { id: string; nome: string };

/** A conta de cada card, feita sobre o que a API já devolveu. */
export type ResumoDoCloser = {
  id: string;
  nome: string;
  /** Minutos livres no intervalo que está na tela. */
  minutosLivres: number;
  /** Só os de HOJE. "Tem horário esta semana" não ajuda quem precisa encaixar
   *  uma conversa ainda hoje, que é o pedido mais comum do SDR. */
  minutosHoje: number;
  /** Quando é o próximo horário livre, já em texto ("hoje 17:00"). */
  proximo: string;
  calls: number;
};

const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const PASSO = 30;

/** Iniciais, como no resto do CRM. */
const iniciais = (nome: string) => nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase();

/**
 * O resumo de cada closer, a partir das janelas e da ocupação.
 *
 * "Livre" aqui é o que sobra depois de descontar o que já tem call em cima —
 * mostrar 151 horas livres com a agenda cheia seria o mesmo erro de antes,
 * só que com outro número.
 */
export function resumirCloser(
  closer: Closer,
  dias: string[],
  janelasPorDia: Record<string, Record<string, Faixa[]>>,
  ocupacao: { ownerId: string; start: string; duration: number }[],
  agora: number,
  hoje: string,
): ResumoDoCloser {
  let minutosLivres = 0;
  let minutosHoje = 0;
  let proximo = '';
  const ocupados = ocupacao.filter((o) => o.ownerId === closer.id)
    .map((o) => ({ de: Date.parse(o.start), ate: Date.parse(o.start) + o.duration * 60_000 }));

  for (const dia of dias) {
    for (const faixa of janelasPorDia[dia]?.[closer.id] ?? []) {
      for (let m = minutos(faixa.inicio); m < minutos(faixa.fim); m += PASSO) {
        /* O instante do bloco em UTC: a agenda é de Brasília, que está três
           horas atrás, e sem isso "livre agora" erraria por três horas. */
        const inicio = Date.parse(`${dia}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00.000Z`) + 3 * 3_600_000;
        if (inicio < agora) continue;
        if (ocupados.some((o) => inicio < o.ate && inicio + PASSO * 60_000 > o.de)) continue;
        minutosLivres += PASSO;
        if (dia === hoje) minutosHoje += PASSO;
        if (!proximo) {
          const hora = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
          proximo = dia === hoje
            ? `hoje ${hora}`
            : `${DIAS_CURTOS[new Date(`${dia}T12:00:00Z`).getUTCDay()]} ${dia.slice(8)}/${dia.slice(5, 7)}, ${hora}`;
        }
      }
    }
  }
  return {
    id: closer.id, nome: closer.nome, minutosLivres, minutosHoje, proximo,
    calls: ocupacao.filter((o) => o.ownerId === closer.id).length,
  };
}

/** Um horário da visão "todos juntos", com quem está livre nele. */
export type HorarioDeTodos = {
  dia: string;
  minuto: number;
  hora: string;
  inicioISO: string;
  /** Quem pode atender nesta hora, na ordem da lista de closers. */
  livres: Closer[];
};

/**
 * OS HORÁRIOS DE TODO MUNDO, SOMADOS — e não sobrepostos.
 *
 * Na grade de uma pessoa, duas pílulas no mesmo horário ficariam uma em cima
 * da outra, e por isso `horariosQueCabem` dá o horário ao PRIMEIRO closer que
 * o oferece. Com as quatro agendas abertas 24/7 desde 08/12 isso tem um efeito
 * ruim de ler: o primeiro da lista fica com tudo e os outros três aparecem com
 * zero, enquanto os cards dizem que cada um tem 50 horas livres.
 *
 * Aqui a pergunta é outra — "quem pode atender às 10:00?" —, e a resposta é
 * uma linha por horário com a CONTAGEM de quem está livre. Nada se perde e
 * nada se sobrepõe: o SDR vê o horário primeiro e escolhe a pessoa depois,
 * que é a ordem em que ele realmente decide quando o lead só tem uma janela.
 */
export function horariosDeTodos(opcoes: {
  dias: string[];
  closers: Closer[];
  janelasPorDia: Record<string, Record<string, Faixa[]>>;
  ocupacao: { ownerId: string; start: string; duration: number }[];
  duracao: number;
  instante: (data: string, hora: string) => number;
  agora: number;
}): HorarioDeTodos[] {
  const { dias, closers, janelasPorDia, ocupacao, duracao, instante, agora } = opcoes;
  const fora: HorarioDeTodos[] = [];
  for (const dia of dias) {
    /* Um mapa por horário: a chave é o minuto do dia, e o valor é quem cabe
       nele. Assim a ordem da lista de closers é preservada sem ordenar de
       novo. */
    const porMinuto = new Map<number, Closer[]>();
    for (const quem of closers) {
      for (const faixa of janelasPorDia[dia]?.[quem.id] ?? []) {
        const fim = minutos(faixa.fim);
        for (let m = minutos(faixa.inicio); m + duracao <= fim; m += duracao) {
          const hora = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
          const comeca = instante(dia, hora);
          if (comeca < agora) continue;
          const termina = comeca + duracao * 60_000;
          const ocupado = ocupacao.some((o) => {
            if (o.ownerId !== quem.id) return false;
            const i = Date.parse(o.start);
            return comeca < i + o.duration * 60_000 && termina > i;
          });
          if (ocupado) continue;
          const ja = porMinuto.get(m);
          if (ja) ja.push(quem); else porMinuto.set(m, [quem]);
        }
      }
    }
    for (const [minuto, livres] of [...porMinuto.entries()].sort((a, b) => a[0] - b[0])) {
      const hora = `${String(Math.floor(minuto / 60)).padStart(2, '0')}:${String(minuto % 60).padStart(2, '0')}`;
      fora.push({ dia, minuto, hora, inicioISO: new Date(instante(dia, hora)).toISOString(), livres });
    }
  }
  return fora;
}

const rotuloDoDia = (dia: string, hoje: string) => dia === hoje
  ? 'Hoje'
  : `${DIAS_CURTOS[new Date(`${dia}T12:00:00Z`).getUTCDay()]} ${dia.slice(8)}/${dia.slice(5, 7)}`;

export function EscolhaDoCloser({ resumos, cor, onEscolher, todos, hoje, onMarcar }: {
  resumos: ResumoDoCloser[];
  cor: (id: string) => number;
  onEscolher: (id: string) => void;
  /** Os horários somados. Vazio esconde a aba "Ver todos juntos". */
  todos?: HorarioDeTodos[];
  hoje?: string;
  /** Marcar direto da visão somada: o horário já escolhido, e o closer junto. */
  onMarcar?: (closerId: string, inicioISO: string, caixa: DOMRect) => void;
}) {
  /* Duas perguntas, duas abas. "Para quem é a call?" é o caminho de sempre —
     o SDR costuma saber de quem é o lead. "Que horas dá?" é o caminho de
     quando o LEAD é que só tem uma janela, e aí a pessoa vem depois. */
  const podeVerTodos = !!todos?.length && !!onMarcar;
  const [aba, setAba] = useState<'quem' | 'quando'>('quem');
  const vendoTodos = podeVerTodos && aba === 'quando';

  return <div className="cal-escolha">
    <header className="cal-escolha-topo">
      <h2>{vendoTodos ? 'Que horas dá para marcar?' : 'Para quem é a call?'}</h2>
      <p>{vendoTodos
        ? 'Cada horário mostra quantos closers estão livres. Escolha a hora e depois a pessoa.'
        : 'Escolha o closer e a agenda dele abre em seguida.'}</p>
      {podeVerTodos && <div className="cal-escolha-abas" role="tablist">
        <button type="button" role="tab" aria-selected={!vendoTodos}
          className={!vendoTodos ? 'ativa' : ''} onClick={() => setAba('quem')}>Por closer</button>
        <button type="button" role="tab" aria-selected={vendoTodos}
          className={vendoTodos ? 'ativa' : ''} onClick={() => setAba('quando')}>Ver todos juntos</button>
      </div>}
    </header>

    {vendoTodos
      ? <TodosJuntos todos={todos ?? []} hoje={hoje ?? ''} cor={cor} onMarcar={onMarcar!} />
      : <div className="cal-escolha-grade">
        {resumos.map((c) => {
          const horas = c.minutosLivres / 60;
          const hojeHoras = c.minutosHoje / 60;
          return <button key={c.id} type="button" className="cal-escolha-card" onClick={() => onEscolher(c.id)}
            style={{ ['--cor-closer' as string]: `var(--closer-${cor(c.id)})` }}>
            <span className="cal-escolha-avatar">{iniciais(c.nome)}</span>
            <strong>{c.nome}</strong>
            <span className="cal-escolha-linha">
              <CalendarClock size={14} />
              {c.proximo ? <>Próximo horário livre: <b>{c.proximo}</b></> : 'Sem horário livre no período'}
            </span>
            <span className="cal-escolha-linha">
              <Clock size={14} />
              {/* HOJE vem primeiro: é a pergunta que o SDR faz com o lead na
                  linha. A semana fica ao lado, para quem está planejando. */}
              {hojeHoras > 0
                ? <><b>{hojeHoras.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h</b> livres hoje</>
                : 'nada livre hoje'}
              {horas > 0 && <span className="cal-escolha-semana">
                · {horas.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h na semana
              </span>}
            </span>
          </button>;
        })}
      </div>}
  </div>;
}

/**
 * A grade única: uma linha por horário, com quem está livre nele.
 *
 * Exportada porque o modal de agendar do pipeline mostra exatamente isto
 * quando ainda não há closer escolhido. Duas listas parecidas em dois
 * arquivos foi o que fez a grade da Agenda e a mini agenda do modal
 * oferecerem horários diferentes em 02/12.
 */
export function TodosJuntos({ todos, hoje, cor, onMarcar }: {
  todos: HorarioDeTodos[];
  hoje: string;
  /** Sem paleta de closer (o modal não tem uma), todos ficam na cor neutra. */
  cor?: (id: string) => number;
  onMarcar: (closerId: string, inicioISO: string, caixa: DOMRect) => void;
}) {
  const corDe = (id: string) => (cor ? `var(--closer-${cor(id)})` : 'var(--closer-0)');
  /* Aberto: o horário em que o SDR clicou e ainda não escolheu a pessoa. Com
     UM closer livre não há o que escolher — o clique marca direto, senão o
     caminho mais comum ganharia um passo a mais sem necessidade. */
  const [aberto, setAberto] = useState('');
  const porDia: { dia: string; horarios: HorarioDeTodos[] }[] = [];
  for (const h of todos) {
    const ultimo = porDia[porDia.length - 1];
    if (ultimo && ultimo.dia === h.dia) ultimo.horarios.push(h);
    else porDia.push({ dia: h.dia, horarios: [h] });
  }

  if (!porDia.length) return <p className="cal-todos-vazio">Nenhum horário livre no período.</p>;

  return <div className="cal-todos">
    {porDia.map(({ dia, horarios }) => <section key={dia} className="cal-todos-dia">
      <h3>{rotuloDoDia(dia, hoje)}</h3>
      <div className="cal-todos-linhas">
        {horarios.map((h) => {
          const chave = `${h.dia}T${h.hora}`;
          const escolhendoQuem = aberto === chave;
          return <div key={chave} className={`cal-todos-item${escolhendoQuem ? ' aberto' : ''}`}>
            <button type="button" className="cal-todos-hora"
              aria-label={`${h.hora}, ${h.livres.length} closer${h.livres.length > 1 ? 's' : ''} livre${h.livres.length > 1 ? 's' : ''}`}
              onClick={(e) => {
                if (h.livres.length === 1) {
                  onMarcar(h.livres[0].id, h.inicioISO, (e.currentTarget as HTMLElement).getBoundingClientRect());
                  return;
                }
                setAberto((x) => (x === chave ? '' : chave));
              }}>
              <b>{h.hora}</b>
              <span className="cal-todos-conta">
                <Users size={13} />
                {h.livres.length === 1 ? h.livres[0].nome : `${h.livres.length} closers`}
              </span>
              {/* As bolinhas de quem está livre: dá para reconhecer o time de
                  relance, sem abrir. */}
              <span className="cal-todos-pontos">
                {h.livres.slice(0, 4).map((q) => <i key={q.id} title={q.nome}
                  style={{ background: corDe(q.id) }}>{iniciais(q.nome)}</i>)}
                {h.livres.length > 4 && <i className="mais">+{h.livres.length - 4}</i>}
              </span>
            </button>
            {escolhendoQuem && <div className="cal-todos-quem" role="group" aria-label={`Quem atende às ${h.hora}`}>
              {h.livres.map((q) => <button key={q.id} type="button"
                onClick={(e) => onMarcar(q.id, h.inicioISO, (e.currentTarget as HTMLElement).getBoundingClientRect())}>
                <i style={{ background: corDe(q.id) }}>{iniciais(q.nome)}</i>
                {q.nome}
              </button>)}
            </div>}
          </div>;
        })}
      </div>
    </section>)}
  </div>;
}
