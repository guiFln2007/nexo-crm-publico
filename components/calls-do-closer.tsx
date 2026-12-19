'use client';

// O aviso de call do closer: o que aparece na TELA de quem vai atender.
//
// O e-mail e o push resolvem quem está longe do CRM. Quem está com o CRM
// aberto, trabalhando no pipeline, não tem nada que o avise — e call marcada
// para dentro de meia hora é a única coisa do dia com hora marcada. Era
// perfeitamente possível perder uma call estando dentro do sistema que a
// marcou.
//
// Quatro peças, todas tiradas do MESMO documento que a tela já carrega
// (`state.meetings`, atualizado de 15 em 15 segundos). Nenhuma rota nova:
// consultar o servidor de 20 em 20 segundos por aba foi o que derrubou o D1
// em 20/11.
//
//   1. o card grande no canto, com som próprio, quando a call é marcada e
//      depois nos marcos de 30 e de 5 minutos;
//   2. a faixa fixa no topo com a contagem, vermelha e pulsando nos últimos
//      15 minutos;
//   3. o bloco "Suas calls de hoje" na Visão geral;
//   4. a lista para o sino, com contador.
//
// Quem marcou também é avisado: o SDR recebe o marco de 30 minutos da call
// que ele agendou. Ele é quem confirma com o lead quando o closer entra numa
// call e não sai.

import {useEffect, useMemo, useRef, useState} from 'react';
import {CalendarClock, Clock, ExternalLink, Phone, X} from 'lucide-react';
import type {Contact, Deal, Meeting, State} from '@/lib/crm';
import {DURACAO_CALL} from '@/lib/agenda';

/** Uma call do dia, já resolvida: lead, horário e o meu papel nela. */
export type CallDoDia = {
  meeting: Meeting;
  deal: Deal | undefined;
  contato: Contact | undefined;
  nome: string;
  telefone: string;
  inicio: number;
  fim: number;
  /** Sou o closer dela, ou fui eu que marquei. */
  papel: 'closer' | 'sdr';
};

const MARCA_VISTAS = 'nexo-calls-vistas';
/* Os marcos em que o CRM interrompe quem está trabalhando. São os mesmos do
   e-mail (30) e do push (5): três avisos no mesmo horário em canais
   diferentes é o que faz a equipe desligar todos. */
const MARCOS = [30, 5] as const;

const dois = (n: number) => String(n).padStart(2, '0');

/** "15:00", no fuso do workspace. */
export function horaDe(iso: string, tz = 'America/Sao_Paulo') {
  const f = new Intl.DateTimeFormat('pt-BR', {timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
  return f.format(new Date(iso));
}

/** O dia (em AAAA-MM-DD, no fuso do workspace) de um instante. */
function diaDe(iso: string | number, tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', {timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'});
  return f.format(new Date(iso));
}

/** "em 25 min", "agora", "em 2 h 10". */
export function faltaTexto(ms: number) {
  if (ms <= 0) return 'agora';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `em ${min} min`;
  return `em ${Math.floor(min / 60)} h ${dois(min % 60)}`;
}

/**
 * As calls de hoje que são minhas: as que eu atendo e as que eu marquei.
 *
 * Cancelada sai; realizada fica (o closer precisa ver o que já fez no dia, e
 * é a única lista onde isso aparece junto).
 */
export function callsDoDia(state: State | null, actorId: string, agora = Date.now()): CallDoDia[] {
  if (!state) return [];
  const tz = state.settings?.timezone || 'America/Sao_Paulo';
  const hoje = diaDe(agora, tz);
  const saida: CallDoDia[] = [];
  for (const m of state.meetings || []) {
    if (m.status === 'Cancelada') continue;
    if (diaDe(m.start, tz) !== hoje) continue;
    const deal = state.deals?.find(d => d.id === m.dealId);
    const souCloser = m.ownerId === actorId;
    const souSdr = !!deal && deal.sdrId === actorId;
    if (!souCloser && !souSdr) continue;
    const contato = deal ? state.contacts?.find(c => c.id === deal.contactId) : undefined;
    const inicio = Date.parse(m.start);
    saida.push({
      meeting: m, deal, contato,
      nome: contato?.name || 'Lead',
      telefone: contato?.phone || '',
      inicio, fim: inicio + (m.duration || DURACAO_CALL) * 60_000,
      papel: souCloser ? 'closer' : 'sdr',
    });
  }
  return saida.sort((a, b) => a.inicio - b.inicio);
}

type Aviso = {chave: string; call: CallDoDia; tipo: 'marcada' | 'marco'; minutos: number};

/**
 * O estado dos avisos de call.
 *
 * A memória do que já foi avisado mora no `localStorage`, e não no React: sem
 * isso, um F5 às 14h55 traria de volta o card do marco de 5 minutos, e trocar
 * de tela (que remonta a árvore) faria o mesmo.
 */
export function useAvisoDeCall(state: State | null, actorId: string, ligado: boolean, tocar: () => void) {
  const [agora, setAgora] = useState(() => Date.now());
  const [fila, setFila] = useState<Aviso[]>([]);
  const vistas = useRef<Set<string>>(new Set());
  const primeira = useRef(true);
  const tocarRef = useRef(tocar);
  tocarRef.current = tocar;

  useEffect(() => {
    try {
      const guardado = JSON.parse(localStorage.getItem(MARCA_VISTAS) || '[]') as string[];
      vistas.current = new Set(Array.isArray(guardado) ? guardado : []);
    } catch { /* aba privada: a memória é só desta sessão */ }
  }, []);

  /* O relógio bate de 20 em 20 segundos. É o suficiente para a contagem não
     parecer travada e para o marco de 5 minutos cair dentro da janela — e
     barato, porque não fala com o servidor: só relê o documento que a tela já
     tem. */
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);

  const calls = useMemo(() => callsDoDia(state, actorId, agora), [state, actorId, agora]);

  const lembrar = (chave: string) => {
    vistas.current.add(chave);
    try { localStorage.setItem(MARCA_VISTAS, JSON.stringify([...vistas.current].slice(-80))); }
    catch { /* sem storage */ }
  };

  useEffect(() => {
    if (!ligado || !actorId) return;
    const novos: Aviso[] = [];
    for (const c of calls) {
      if (c.meeting.status !== 'Agendada') continue;
      const falta = c.inicio - agora;

      /* Call marcada agora, para mim, enquanto eu estava com a tela aberta.
         Na primeira rodada isto é pulado: entrar no CRM às 14h não pode
         despejar na tela toda call que já estava marcada. */
      const chaveNova = `nova:${c.meeting.id}:${c.meeting.start}`;
      if (!primeira.current && c.papel === 'closer' && !vistas.current.has(chaveNova) && falta > 0) {
        novos.push({chave: chaveNova, call: c, tipo: 'marcada', minutos: Math.round(falta / 60_000)});
        lembrar(chaveNova);
        continue;
      }
      if (primeira.current) lembrar(chaveNova);

      for (const marco of MARCOS) {
        /* A janela é "do marco até o marco menos dois minutos": o relógio bate
           de 20 em 20 segundos, então ela sempre é pega, e uma aba que ficou
           suspensa (celular com a tela apagada) não dispara um aviso de 30
           minutos quando faltam 4. */
        const dentro = falta <= marco * 60_000 && falta > (marco - 2) * 60_000;
        if (!dentro) continue;
        // O SDR só é avisado no marco de 30: aos 5 a call é do closer.
        if (c.papel === 'sdr' && marco !== 30) continue;
        const chave = `marco:${c.meeting.id}:${c.meeting.start}:${marco}`;
        if (vistas.current.has(chave)) continue;
        novos.push({chave, call: c, tipo: 'marco', minutos: marco});
        lembrar(chave);
      }
    }
    primeira.current = false;
    if (!novos.length) return;
    setFila(atual => [...novos.filter(n => !atual.some(a => a.chave === n.chave)), ...atual].slice(0, 3));
    tocarRef.current();
  }, [calls, agora, ligado, actorId]);

  const proxima = calls.find(c => c.meeting.status === 'Agendada' && c.fim > agora);
  return {
    calls, agora, proxima, fila,
    fechar: (chave: string) => setFila(f => f.filter(a => a.chave !== chave)),
    /** Quantas calls ainda vão acontecer hoje — o número do sino. */
    pendentes: calls.filter(c => c.meeting.status === 'Agendada' && c.fim > agora).length,
  };
}

// --- as peças de tela -------------------------------------------------------

/** O card grande no canto. Não fecha sozinho: call perdida é prejuízo. */
export function AvisosDeCall({fila, fechar, onAbrir, onAgenda}: {
  fila: Aviso[]; fechar: (chave: string) => void;
  onAbrir: (dealId: string) => void; onAgenda: () => void;
}) {
  if (!fila.length) return null;
  return <div className="avisos-call" role="status" aria-live="polite">
    {fila.map(a => {
      const urgente = a.tipo === 'marco' && a.minutos <= 5;
      return <div key={a.chave} className={`aviso-call${urgente ? ' urgente' : ''}`}>
        <span className="aviso-call-icone"><Phone size={18} /></span>
        <div className="aviso-call-texto">
          <strong>{a.tipo === 'marcada'
            ? 'Call marcada para você'
            : a.call.papel === 'sdr'
              ? `Call que você marcou começa em ${a.minutos} min`
              : `Sua call começa em ${a.minutos} min`}</strong>
          <p>{a.call.nome} · {horaDe(a.call.meeting.start)}{a.tipo === 'marcada' ? ` · ${faltaTexto(a.call.inicio - Date.now())}` : ''}</p>
          <div className="aviso-call-acoes">
            {!!a.call.deal && <button type="button" className="btn" onClick={() => {onAbrir(a.call.deal!.id); fechar(a.chave);}}>
              <ExternalLink size={14} />Abrir o card
            </button>}
            <button type="button" className="btn" onClick={() => {onAgenda(); fechar(a.chave);}}>
              <CalendarClock size={14} />Ver na agenda
            </button>
          </div>
        </div>
        <button type="button" className="icon-btn aviso-call-fechar" aria-label="Fechar aviso" onClick={() => fechar(a.chave)}>
          <X size={16} />
        </button>
      </div>;
    })}
  </div>;
}

/**
 * A faixa fixa no topo, com a contagem.
 *
 * Só aparece quando falta menos de uma hora, ou quando a call está
 * acontecendo. Faixa que mora na tela o dia inteiro deixa de ser vista.
 */
export function FaixaDaCall({call, agora, onAbrir, onAgenda}: {
  call: CallDoDia | undefined; agora: number;
  onAbrir: (dealId: string) => void; onAgenda: () => void;
}) {
  if (!call) return null;
  const falta = call.inicio - agora;
  if (falta > 60 * 60_000) return null;
  const emCurso = falta <= 0 && call.fim > agora;
  const quase = falta > 0 && falta <= 15 * 60_000;
  return <div className={`faixa-call${quase ? ' quase' : ''}${emCurso ? ' em-curso' : ''}`} role="status">
    <span className="faixa-call-marca"><Clock size={15} /></span>
    <strong>{emCurso ? 'Call acontecendo agora' : `Call ${faltaTexto(falta)}`}</strong>
    <span className="faixa-call-lead">{call.nome} · {horaDe(call.meeting.start)}
      {call.papel === 'sdr' && <em> · você marcou</em>}</span>
    <span className="faixa-call-acoes">
      {!!call.deal && <button type="button" className="text-btn" onClick={() => onAbrir(call.deal!.id)}>Abrir o card</button>}
      <button type="button" className="text-btn" onClick={onAgenda}>Ver na agenda</button>
    </span>
  </div>;
}

/** O bloco da Visão geral: o dia do closer em cinco linhas. */
export function CallsDeHoje({calls, agora, onAbrir, onAgenda}: {
  calls: CallDoDia[]; agora: number;
  onAbrir: (dealId: string) => void; onAgenda: () => void;
}) {
  if (!calls.length) return null;
  return <section className="calls-hoje">
    <div className="calls-hoje-topo">
      <h3>Suas calls de hoje</h3>
      <button type="button" className="text-btn" onClick={onAgenda}><CalendarClock size={14} />Abrir a agenda</button>
    </div>
    <ul>
      {calls.slice(0, 6).map(c => {
        const passou = c.fim <= agora || c.meeting.status === 'Realizada';
        const falta = c.inicio - agora;
        const emCurso = !passou && falta <= 0;
        return <li key={c.meeting.id} className={passou ? 'passou' : emCurso ? 'em-curso' : ''}>
          <b>{horaDe(c.meeting.start)}</b>
          <span className="calls-hoje-nome">{c.nome}
            {c.papel === 'sdr' && <em>você marcou</em>}
          </span>
          <span className="calls-hoje-quando">
            {c.meeting.status === 'Realizada' ? 'realizada' : passou ? 'encerrada' : emCurso ? 'agora' : faltaTexto(falta)}
          </span>
          {!!c.deal && <button type="button" className="text-btn" onClick={() => onAbrir(c.deal!.id)}>Abrir</button>}
        </li>;
      })}
    </ul>
  </section>;
}
