'use client';

// As peças do no-show na tela, num arquivo só.
//
// Elas aparecem em quatro lugares — o card do pipeline, o menu do card (que é
// o caminho do celular), a ficha do lead e a lista de calls da Agenda —, e a
// regra de QUANDO cada botão existe tem de ser a mesma nos quatro. Repetir
// `stage === 'scheduled' && achar a call agendada` em quatro arquivos é como
// a grade da Agenda e a mini agenda do modal divergiram em 02/12: as duas
// contas pareciam iguais e ofereciam horários diferentes.
//
// Recebem tudo por props, como o `MenuDoCard`: o contexto do CRM é privado de
// `crm.tsx`.

import {useEffect, useState} from 'react';
import {CalendarPlus, Clock, UserX, Undo2} from 'lucide-react';
import {callDoNoShow, desde, horaDaCall, origemDoContato, podeDesfazer, segundosParaDesfazer, ultimoContato, urgencia} from '@/lib/no-show';
import type {Deal, Meeting, Message} from '@/lib/crm';

/**
 * O relógio da contagem do desfazer.
 *
 * Bate de SEGUNDO em segundo, e só enquanto existe um no-show desfazível na
 * tela: contador que anda de 20 em 20 segundos (o passo do aviso de call)
 * parece travado quando o que ele mostra é "9:58". Sem no-show na tela ele não
 * liga intervalo nenhum — isto roda no pipeline inteiro, com dezenas de cards.
 */
export function useRelogioDoNoShow(ativo: boolean) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!ativo) return;
    setAgora(Date.now());
    const t = setInterval(() => setAgora(Date.now()), 1_000);
    return () => clearInterval(t);
  }, [ativo]);
  return agora;
}

/** A call que o botão No-show vai marcar, se existir. */
export const callParaNoShow = (deal: Deal, meetings: Meeting[]) =>
  deal.stage === 'scheduled' ? callDoNoShow(deal, meetings) : undefined;

/**
 * O horário da call já passou?
 *
 * É o que decide o DESTAQUE do botão. Antes da hora ele existe — o lead pode
 * avisar que não vem —, mas é depois dela que a pergunta "apareceu?" fica em
 * aberto, e é aí que o botão tem de saltar aos olhos de quem abre o card.
 */
export const callJaPassou = (call: Meeting, agora: number) => Date.parse(call.start) < agora;

/** A etiqueta do card: diz que houve no-show e em que horário. */
export function EtiquetaNoShow({deal, timeZone}: {deal: Deal; timeZone?: string}) {
  if (!deal.noShow) return null;
  return <span className="tag no-show" title={`Marcado por ${deal.noShow.porNome}`}>
    <UserX size={10} /> No-show {horaDaCall(deal.noShow.inicioDaCall, timeZone)}
  </span>;
}

/**
 * O botão de marcar.
 *
 * `destacado` sai de `callJaPassou`, e não de uma classe que quem chama
 * escolhe: a regra do destaque é desta peça.
 */
export function BotaoNoShow({call, agora, busy, onMarcar, compacto = false}: {
  call: Meeting;
  agora: number;
  busy?: boolean;
  onMarcar: () => void;
  compacto?: boolean;
}) {
  const passou = callJaPassou(call, agora);
  return <button
    type="button"
    className={`card-no-show${passou ? ' passou' : ''}${compacto ? ' compacto' : ''}`}
    disabled={busy}
    title={passou
      ? `A call das ${horaDaCall(call.start)} já passou. O lead apareceu?`
      : `Marcar que o lead não apareceu na call das ${horaDaCall(call.start)}`}
    onClick={onMarcar}>
    <UserX size={13} />No-show
  </button>;
}

/**
 * O que aparece DEPOIS do no-show: remarcar, e desfazer enquanto dá.
 *
 * O contador é o que faz o desfazer ser honesto. Sem ele a pessoa não sabe que
 * o botão vai sumir, e descobre no momento em que precisa dele.
 */
export function AcoesPosNoShow({deal, agora, busy, onRemarcar, onDesfazer}: {
  deal: Deal;
  agora: number;
  busy?: boolean;
  onRemarcar: () => void;
  onDesfazer: () => void;
}) {
  if (!deal.noShow) return null;
  const resta = segundosParaDesfazer(deal.noShow, agora);
  const daDesfazer = podeDesfazer(deal.noShow, agora);
  return <div className="no-show-acoes">
    <button type="button" className="card-remarcar" disabled={busy} onClick={onRemarcar}
      title="Abrir o agendamento com os horários livres do closer">
      <CalendarPlus size={13} />Remarcar
    </button>
    {daDesfazer && <button type="button" className="text-btn muted" disabled={busy} onClick={onDesfazer}
      title={`Desfazer o no-show e devolver a call. Vence em ${Math.ceil(resta / 60)} min.`}>
      <Undo2 size={13} />Desfazer ({Math.floor(resta / 60)}:{String(resta % 60).padStart(2, '0')})
    </button>}
  </div>;
}

/**
 * O relógio do CONTADOR DE CONTATO, de minuto em minuto.
 *
 * Separado do relógio do desfazer, que bate de segundo em segundo e só vive
 * dez minutos: aqui o que muda é "há 2h 15min", e um tique por segundo seria
 * 59 renderizações jogadas fora por minuto, em todo card da coluna.
 *
 * Ele acorda no segundo zero do minuto seguinte e só então passa a bater de
 * minuto em minuto — senão o número viraria em instantes diferentes em cada
 * card, dependendo de quando cada um montou.
 */
export function useRelogioDeMinuto(ativo: boolean) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!ativo) return;
    let intervalo: ReturnType<typeof setInterval> | undefined;
    setAgora(Date.now());
    const alinhar = setTimeout(() => {
      setAgora(Date.now());
      intervalo = setInterval(() => setAgora(Date.now()), 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => { clearTimeout(alinhar); if (intervalo) clearInterval(intervalo); };
  }, [ativo]);
  return agora;
}

/**
 * Há quanto tempo ninguém fala com este lead.
 *
 * O custo do no-show não é a call perdida: é o lead esfriando enquanto
 * ninguém remarca. O número anda sozinho e muda de cor — verde até 2h,
 * amarelo até 24h, vermelho depois —, e o tooltip diz DE ONDE ele saiu:
 * número sem procedência não se audita, e a diferença entre "a última
 * mensagem foi ontem" e "ninguém nunca falou com ele" muda o que se faz.
 */
export function ContadorDeContato({deal, mensagens, agora, timeZone}: {
  deal: Deal;
  mensagens: Message[];
  agora: number;
  timeZone?: string;
}) {
  const contato = ultimoContato(deal, mensagens);
  if (!contato) return null;
  return <span className={`no-show-contato ${urgencia(contato.em, agora)}`}
    title={origemDoContato(contato, timeZone)}>
    <Clock size={10} />
    Último contato {desde(contato.em, agora)}
  </span>;
}
