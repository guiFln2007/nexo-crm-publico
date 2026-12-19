'use client';

// A Agenda como calendário.
//
// Era uma lista de calls com chips de janela por dia da semana. Virou grade:
// dá para ver o dia inteiro de uma vez, onde tem buraco e onde tem call —
// que é o que alguém abre uma agenda para saber.
//
// Dois papéis olham a mesma grade com perguntas diferentes, e o que muda é o
// que o clique FAZ:
//
// - **Closer**: a agenda serve para uma coisa só, deixar horário disponível.
//   Clicar num quadrinho marca ou desmarca; arrastar marca a faixa. Ele nunca
//   abre o modal de agendar — closer não marca call, ele recebe.
// - **SDR**: vê o verde que o closer deixou e clica para marcar. O clique abre
//   o modal já com o closer e o horário.
// - **Dono**: vê todo mundo. Com um closer escolhido no filtro, edita a agenda
//   dele; com "todos os closers", clica para marcar como o SDR.
//
// Em qualquer papel, clicar numa call já marcada abre o card do lead.

import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, CalendarCheck, CalendarDays, Check, ChevronLeft, ChevronRight, EllipsisVertical, History, LoaderCircle, Lock, LockOpen, Menu, Plus, Repeat, Users} from 'lucide-react';
import {DURACAO_CALL, instante} from '@/lib/agenda';
import {CartaoHorario, type PedidoCartao, type Repeticao} from './agenda-cartao';
import {EscolhaDoCloser, horariosDeTodos, resumirCloser} from './agenda-escolha';
import {CartaoConfirmarCall, type LeadParaCall, type PedidoDeCall} from './agenda-confirmar';
import {HistoricoDaAgenda} from './agenda-historico';
import {horariosQueCabem, minutos, paraHora} from '@/lib/agenda-regras';

const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
/** Por extenso, para o aviso dizer "toda segunda" e não "toda seg". */
const DIAS_LONGOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const PASSO = 30;
const ALTURA = 34;
/** A call do CRM tem uma hora: é o passo das pílulas de horário. */
const DURACAO = DURACAO_CALL;
/** Onde a grade de 00h–24h abre rolada: o dia costuma começar aqui. */
const ABRE_EM = '07:00';

/** Cor do bloco pelo que aconteceu com a call. */
const COR_ETAPA: Record<string, string> = {
  scheduled: 'agendada', callDone: 'feita', won: 'win', lost: 'loss', followup: 'fup',
};

type Faixa = {inicio: string; fim: string};
type Call = {id: string; dealId: string; closerId: string; start: string; duration: number; status: string; titulo: string; etapa: string};
type Dados = {
  de: string; ate: string; hoje: string;
  closers: {id: string; nome: string}[];
  souDono: boolean; souCloser: boolean; meuId: string;
  regras: {id: string; memberId: string; dia: number; inicio: string; fim: string}[];
  excecoes: {id: string; memberId: string; data: string; tipo: string; inicio: string | null; fim: string | null}[];
  janelasPorDia: Record<string, Record<string, Faixa[]>>;
  calls: Call[];
  ocupacao: {ownerId: string; start: string; duration: number}[];
  grade: {de: string; ate: string};
  expediente: {de: string; ate: string};
};

/** Uma marcação que a tela já mostra e o servidor ainda está gravando. */
type Pendente = {id: number; dia: string; de: number; ate: number; ligar: boolean};
/**
 * O gesto esperando confirmação.
 *
 * Clicar passou a NÃO gravar. O clique monta este pedido, o popover mostra o
 * horário escrito por extenso e só o "Confirmar" chama a API. É o que separa
 * "o que eu mirei" de "o que o CRM entendeu" — e foi a falta disso que deixou
 * catorze horários errados no banco antes de alguém perceber.
 */
type Pedido = {
  dia: string; de: number; ate: number; ligar: boolean;
  /** A faixa contínua em que o clique caiu, quando ele caiu dentro de uma.
      É o que permite oferecer "remover a faixa toda" sem fazer a pessoa
      arrastar de ponta a ponta. */
  faixa?: {de: number; ate: number};
  caixa: {left: number; top: number; width: number; height: number};
};

const somaDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/* A agenda já buscada, por intervalo e closer. Fora do componente de
   propósito: ela precisa sobreviver à troca de tela, que é exatamente quando
   o CRM desmonta e remonta a Agenda. Some ao recarregar a página. */
const CACHE = new Map<string, Dados>();
/* As buscas que já estão no ar, por chave.
   Sem isto, o prefetch do hover e a busca do clique viravam DUAS requisições
   da mesma semana disputando a mesma rede: no 4G a Agenda passou de 2,4s
   para 3,9s — o prefetch atrapalhava em vez de ajudar. Quem chega depois
   espera a promessa que já existe. */
const EM_VOO = new Map<string, Promise<Dados | null>>();

/** Uma busca por chave: quem pedir de novo recebe a mesma promessa. */
function buscarAgenda(de: string, ate: string, closerId: string): Promise<Dados | null> {
  const chave = `${de}|${ate}|${closerId}`;
  const voando = EM_VOO.get(chave);
  if (voando) return voando;
  const q = new URLSearchParams({de, ate});
  if (closerId) q.set('closerId', closerId);
  const promessa = fetch(`/api/agenda?${q}`, {credentials: 'same-origin'})
    .then(async r => {
      if (!r.ok) throw new Error((await r.json() as {error?: string}).error || 'não carregou');
      const j = await r.json() as Dados;
      CACHE.set(chave, j);
      if (CACHE.size > 20) CACHE.delete(CACHE.keys().next().value as string);
      return j;
    })
    .finally(() => EM_VOO.delete(chave));
  EM_VOO.set(chave, promessa);
  return promessa;
}
/** Esvazia o que está guardado depois de gravar: o que mudou tem de reaparecer. */
function limparCache() { CACHE.clear(); EM_VOO.clear(); }

/**
 * Busca a semana atual antes de alguém pedir.
 *
 * `/api/agenda` leva cerca de dois segundos: ela carrega o documento inteiro
 * do CRM no servidor para saber as calls. Enquanto isso não muda, o jeito de
 * a Agenda abrir na hora é começar a busca quando a INTENÇÃO aparece — o
 * mouse no item do menu, o dedo encostando —, e não no clique. Quando o
 * clique vem, a resposta costuma já estar guardada.
 *
 * Uma requisição por sessão, só com intenção: não é laço, e não repete o
 * erro de 20/11 de bater no banco de minuto em minuto.
 */
export function prefetchAgenda() {
  const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  const domingo = somaDias(hoje, -new Date(`${hoje}T12:00:00Z`).getUTCDay());
  const sabado = somaDias(domingo, 6);
  if (CACHE.has(`${domingo}|${sabado}|`)) return;
  // A mesma função do clique: se ele vier no meio, aproveita esta busca.
  void buscarAgenda(domingo, sabado, '').catch(() => {/* prefetch que falha é só um download que não houve */});
}
const diaDaSemana = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const rotuloDia = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
/** As iniciais de quem, como no avatar do resto do CRM. */
const iniciaisDe = (nome: string) => nome.trim().split(/\s+/).slice(0, 2).map(p => p[0] || '').join('').toUpperCase();
const hojeBr = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
/**
 * A data de BRASÍLIA de um instante.
 *
 * `start.slice(0, 10)` é a data em UTC, e UTC está três horas à frente: a call
 * das 22:00 de uma terça é gravada como quarta 01:00Z. Comparar o texto cru
 * com a coluna desenhava a call no DIA SEGUINTE — um defeito que só aparece
 * depois das 21h, que é justamente o horário que a agenda passou a liberar.
 */
const diaBrDoISO = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);
/** Um dia em minutos: o divisor entre a noite de hoje e a madrugada de amanhã. */
const DIA_EM_MIN = 24 * 60;
/** Minutos desde a meia-noite, em Brasília. */
const agoraEmMinutos = () => {
  const br = new Date(Date.now() - 3 * 3_600_000).toISOString();
  return Number(br.slice(11, 13)) * 60 + Number(br.slice(14, 16));
};

/** O domingo da semana de uma data. */
const inicioDaSemana = (d: string) => somaDias(d, -diaDaSemana(d));

export function AgendaCalendario({onAbrirLead, onAgendar, notify, revisao, leads, onMarcarCall, onNovoLead}: {
  onAbrirLead: (dealId: string) => void;
  /** O caminho sem horário escolhido (o botão da coluna): abre o modal. */
  onAgendar: (dados: {closerId: string; start: string}) => void;
  /** Os leads que esta pessoa pode marcar — já filtrados pelo CRM. */
  leads: LeadParaCall[];
  /** Grava a call. Devolve `true` quando deu certo. */
  onMarcarCall: (dados: {dealId: string; closerId: string; start: string; notes: string}) => Promise<boolean>;
  /** Abre o cadastro rápido de lead e avisa quando um novo nascer. */
  onNovoLead: (aoCriar: (dealId: string) => void) => void;
  /* A revisão do documento do CRM. Quando ela muda, alguém gravou alguma
     coisa — e pode ter sido a call que acabou de ser marcada DESTA tela, pelo
     modal do CRM, que a Agenda não vê passar. Sem isto, o SDR marcava a call,
     o CRM gravava, e a grade continuava oferecendo aquele horário até a
     página ser recarregada: o cache servia a resposta antiga. */
  revisao: number;
  /* A mesma função do CRM: o quarto parâmetro é o que põe "Desfazer" no aviso
     e estica o tempo dele na tela. Marcar horário é o gesto mais repetido da
     Agenda, e o mais fácil de errar por um quadrinho. */
  notify: (texto: string, erro?: boolean, som?: 'success' | 'error' | 'win', desfazer?: () => void) => void;
}) {
  const [vista, setVista] = useState<'dia' | 'semana' | 'mes'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches ? 'dia' : 'semana');
  const [foco, setFoco] = useState(hojeBr());
  /* O closer que o SDR está olhando. Fica lembrado entre visitas — ele marca
     call para o mesmo time toda semana —, mas "Trocar closer" está sempre à
     vista para não virar uma escolha presa. */
  const [closerGuardado, setCloserFiltro] = useState(() =>
    typeof window === 'undefined' ? '' : localStorage.getItem('nexo-agenda-closer') || '');
  const escolherCloser = useCallback((id: string) => {
    setCloserFiltro(id);
    /* No celular a agenda de uma pessoa abre no DIA: a semana inteira em
       390px não ajuda quem só quer encaixar uma conversa. */
    if (id && typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches) setVista('dia');
    try {localStorage.setItem('nexo-agenda-closer', id);} catch {/* navegador sem armazenamento */}
  }, []);
  const [d, setD] = useState<Dados | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [agora, setAgora] = useState(0);
  /* O alcance do que está sendo gravado, escolhido no cartão: só naquele dia,
     toda semana no mesmo dia, ou todo dia útil. A última escolha fica
     lembrada para a próxima. */
  const [repeticao, setRepeticao] = useState<Repeticao>('semana');
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [historico, setHistorico] = useState(false);
  /* A call que o SDR escolheu e ainda não confirmou. */
  const [call, setCall] = useState<PedidoDeCall | null>(null);
  /* O lead recém-cadastrado que o cartão deve já trazer escolhido quando
     voltar. Mora aqui porque o cartão é desmontado enquanto o cadastro está
     aberto, e estado desmontado não guarda nada. */
  const [leadNovo, setLeadNovo] = useState('');
  const [marcando, setMarcando] = useState(false);
  /* O mini calendário é uma coluna inteira de 220px. Em tela estreita ele
     tira da grade justamente o que falta para ver o expediente; abaixo de
     1280px ele começa recolhido, e o botão devolve quando se quer. */
  const [lateral, setLateral] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 1280);
  /** Closers desmarcados na lista lateral: somem da grade, não do banco. */
  const [ocultos, setOcultos] = useState<string[]>([]);
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  /* A faixa que acabou de mudar, para a tela responder ao dedo antes do
     servidor: ela pulsa por um instante e some. Sem isso, marcar um horário
     era um quadrinho mudando de tom claro para outro tom claro — o clique
     parecia não ter pegado. */
  const [pulso, setPulso] = useState<{dia: string; de: number; ate: number; id: number} | null>(null);
  const proximoId = useRef(1);

  useEffect(() => {
    if (!pulso) return;
    const t = setTimeout(() => setPulso(null), 420);
    return () => clearTimeout(t);
  }, [pulso]);

  // O intervalo que a tela mostra — e, por tabela, o que a API busca.
  const {de, ate} = useMemo(() => {
    if (vista === 'dia') return {de: foco, ate: foco};
    if (vista === 'semana') {const i = inicioDaSemana(foco); return {de: i, ate: somaDias(i, 6)};}
    const primeiro = `${foco.slice(0, 7)}-01`;
    const ultimo = new Date(Date.UTC(Number(foco.slice(0, 4)), Number(foco.slice(5, 7)), 0)).toISOString().slice(0, 10);
    return {de: inicioDaSemana(primeiro), ate: somaDias(inicioDaSemana(ultimo), 6)};
  }, [vista, foco]);

  /* O que a API BUSCA é sempre a semana inteira, mesmo quando a tela mostra
     um dia só. Duas razões: a escolha do closer precisa responder "quanto
     ele tem livre esta semana" — na visão de Dia do celular ela dizia "nada
     livre" com três horas abertas na quarta —, e pedir a semana uma vez
     serve a qualquer dia que se abra depois, direto do cache. */
  const {de: buscaDe, ate: buscaAte} = useMemo(() => {
    if (vista === 'mes') return {de, ate};
    const i = inicioDaSemana(foco);
    return {de: i, ate: somaDias(i, 6)};
  }, [vista, foco, de, ate]);

  /* `notify` vem do CRM e é uma função nova a cada render. Como dependência
     direta, ela recriava `buscar`, que disparava o efeito, que renderizava de
     novo — um laço de requisições à `/api/agenda` que só parava quando a aba
     fechava. É a mesma classe de carga que derrubou o D1 em 20/11. */
  const notificar = useRef(notify);
  notificar.current = notify;

  const buscar = useCallback(async () => {
    /* A busca NÃO leva o closer escolhido: a resposta traz todos, e quem
       recorta é a tela. Assim trocar de closer não custa uma ida ao servidor
       — e a escolha, que agora é a primeira coisa que o SDR faz, já tem os
       números de todo mundo em mãos. */
    const chave = `${buscaDe}|${buscaAte}|`;
    /* O que já se sabe entra na tela no mesmo quadro, e a busca continua por
       trás. Trocar para a Agenda e voltar custava 2,4 segundos de tela vazia
       toda vez — a mesma semana, o mesmo closer, os mesmos dados. */
    const guardado = CACHE.get(chave);
    if (guardado) {
      setD(guardado);
      setCarregando(false);
    }
    try {
      const novo = await buscarAgenda(buscaDe, buscaAte, '');
      if (novo) setD(novo);
    } catch (e) {notificar.current((e as Error).message, true);}
    finally {setCarregando(false);}
  }, [buscaDe, buscaAte]);

  useEffect(() => {void buscar();}, [buscar]);
  /* Mudou o documento: o que está guardado não vale mais. A primeira
     revisão não dispara nada — ela chega junto com a primeira busca. */
  const revisaoVista = useRef(revisao);
  useEffect(() => {
    if (revisaoVista.current === revisao) return;
    revisaoVista.current = revisao;
    limparCache();
    void buscar();
  }, [revisao, buscar]);
  /* A linha da hora começa em zero e só acerta depois de montado: ler o
     relógio durante o render faz o servidor e o navegador desenharem horas
     diferentes, e o React reclama da hidratação. */
  useEffect(() => {
    const marcar = () => setAgora(Date.now());
    const t0 = setTimeout(marcar, 0);
    const t = setInterval(marcar, 60_000);
    return () => {clearTimeout(t0); clearInterval(t);};
  }, []);

  const dias = useMemo(() => {
    const out: string[] = [];
    for (let x = de; x <= ate; x = somaDias(x, 1)) out.push(x);
    return out;
  }, [de, ate]);

  const inicioGrade = minutos(d?.grade.de || '00:00');
  const fimGrade = minutos(d?.grade.ate || '24:00');
  const linhas = Math.max(1, Math.round((fimGrade - inicioGrade) / PASSO));

  /**
   * O CLOSER GUARDADO PODE NÃO EXISTIR MAIS, e isso trancava o SDR fora da
   * agenda inteira.
   *
   * A escolha vem do `localStorage` e sobrevive a tudo: o closer sair do time,
   * perder a função, ser desativado ou trocar de id (foi o que a unificação de
   * 30/11 fez com quem tinha dois). Apontando para alguém que não está mais em
   * `d.closers`, as duas contas da tela diziam "ninguém" ao mesmo tempo:
   * `closersVisiveis` ficava VAZIO, então a grade não desenhava uma única
   * pílula — e `escolhendo` era falso, porque a tela de escolha só abre com o
   * filtro vazio. O SDR via a semana inteira sem nenhum horário de nenhum
   * closer, sem erro e sem como trocar de closer.
   *
   * Filtro que não casa com ninguém é filtro que não existe. A conta é
   * derivada, e não um efeito que limpa o estado: a tela acerta no primeiro
   * quadro em que os closers chegam, sem um render a mais.
   */
  const closerFiltro = !closerGuardado || (d?.closers ?? []).some(c => c.id === closerGuardado)
    ? closerGuardado : '';

  const closersVisiveis = (d?.closers ?? [])
    .filter(c => !closerFiltro || c.id === closerFiltro)
    .filter(c => !ocultos.includes(c.id));
  const corDoCloser = (id: string) => (d?.closers ?? []).findIndex(c => c.id === id) % 6;

  /* De quem é a agenda que este clique edita. O closer edita a dele e só a
     dele; o dono edita a de quem ele escolheu no filtro. Vazio aqui quer dizer
     "ninguém": é o SDR, e o clique vira marcação de call. */
  const alvoEdicao = d ? (d.souDono ? closerFiltro : (d.souCloser ? d.meuId : '')) : '';
  const editando = !!alvoEdicao;
  /* QUEM PRECISA ESCOLHER. O closer não escolhe: a agenda é a dele. O dono
     continua com a lista de caixas de seleção, que é como ele compara os
     times. Sobra o SDR, que marca call para UMA pessoa de cada vez — e para
     ele a escolha é a primeira tela. */
  const souSdrPuro = !!d && !d.souDono && !d.souCloser;
  const escolhendo = souSdrPuro && !closerFiltro;
  const closerAtual = (d?.closers ?? []).find(c => c.id === closerFiltro);

  /** De quem é a agenda que o cartão está mexendo. */
  const nomeDoAlvo = (d?.closers ?? []).find(c => c.id === alvoEdicao)?.nome
    ?? (d?.souCloser ? 'Minha agenda' : 'Agenda do closer');

  function andar(passo: number) {
    setFoco(f => vista === 'dia' ? somaDias(f, passo)
      : vista === 'semana' ? somaDias(f, passo * 7)
        : new Date(Date.UTC(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1 + passo, 15)).toISOString().slice(0, 10));
  }

  async function mandar(corpo: Record<string, unknown>) {
    const r = await fetch('/api/agenda', {
      method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'},
      body: JSON.stringify(corpo),
    });
    const j = await r.json() as {error?: string};
    if (!r.ok) throw new Error(j.error || 'não foi possível salvar');
    return j;
  }

  /**
   * Marca (ou desmarca) uma faixa — na tela primeiro, no banco depois.
   *
   * A pintura aparece no mesmo quadro do clique e fica como "pendente" até a
   * resposta chegar. Deu erro, a pendência cai, a tela volta ao que o banco diz
   * e o aviso aparece. Não há spinner: quem clica num quadrinho de meia hora
   * não espera carregamento, espera a cor mudar.
   */
  const aplicarRef = useRef<(dia: string, de: number, ate: number, ligar: boolean, alcance: Repeticao, calado?: boolean) => void>(() => {});
  /**
   * Grava, e só então conta o que fez.
   *
   * `alcance` vira as duas coisas que o servidor entende: `repetir` (regra do
   * dia da semana) ou exceção daquela data. "Todo dia útil" é cinco regras —
   * uma por dia —, e por isso vai num laço: o endpoint trabalha com um dia da
   * semana por vez, e inventar um modo novo lá dentro para um caso de
   * interface seria espalhar a regra em dois lugares.
   */
  const aplicar = useCallback(async (dia: string, deMin: number, ateMin: number, ligar: boolean, alcance: Repeticao = 'semana', calado = false) => {
    if (!alvoEdicao) return;
    const id = proximoId.current++;
    /* A FAIXA QUE ATRAVESSA A MEIA-NOITE chega aqui com o fim passando de
       24:00 ("22:00 às 03:00" é 1320 a 1620). Ela é UM pedido ao servidor, que
       a parte em dois dias; o que se parte aqui é só a PINTURA, porque a noite
       e a madrugada são colunas diferentes da grade e a tela responde antes da
       resposta chegar. */
    const atravessa = ateMin > DIA_EM_MIN;
    const marcas = atravessa
      ? [{dia, de: deMin, ate: DIA_EM_MIN}, {dia: somaDias(dia, 1), de: 0, ate: ateMin - DIA_EM_MIN}]
      : [{dia, de: deMin, ate: ateMin}];
    setPendentes(p => [...p, ...marcas.map(m => ({id, dia: m.dia, de: m.de, ate: m.ate, ligar}))]);
    setPulso({dia, de: deMin, ate: Math.min(ateMin, DIA_EM_MIN), id});
    /* O servidor recebe a hora do RELÓGIO: 1620 vira "03:00", e é o fim menor
       que o início que diz a ele que houve volta. */
    const fimDoRelogio = paraHora(atravessa ? ateMin - DIA_EM_MIN : ateMin);
    const fimEscrito = atravessa ? `${fimDoRelogio} do dia seguinte` : fimDoRelogio;
    const repetir = alcance !== 'nao';
    try {
      if (alcance === 'uteis' || alcance === 'todos') {
        /* Um dia da semana por requisição: o endpoint trabalha com um dia de
           cada vez, e o laço começa no domingo da semana do dia escolhido.
           'uteis' vai de segunda a sexta (1 a 5); 'todos' cobre a semana
           inteira (0 a 6), que é como se tira a madrugada de todo dia. */
        const domingo = somaDias(dia, -diaDaSemana(dia));
        const primeiro = alcance === 'todos' ? 0 : 1;
        const ultimo = alcance === 'todos' ? 6 : 5;
        for (let n = primeiro; n <= ultimo; n += 1) {
          await mandar({
            acao: 'disponibilidade.aplicar', memberId: alvoEdicao, data: somaDias(domingo, n),
            inicio: paraHora(deMin), fim: fimDoRelogio, ligar, repetir: true,
          });
        }
      } else {
        await mandar({
          acao: 'disponibilidade.aplicar', memberId: alvoEdicao, data: dia,
          inicio: paraHora(deMin), fim: fimDoRelogio, ligar, repetir,
        });
      }
      limparCache();
      await buscar();
      if (!calado) {
        /* O aviso diz o que ficou valendo, e não "pronto": com "Repetir toda
           semana" ligado, um clique numa terça abre TODAS as terças, e quem
           não lê isso só descobre na semana seguinte. */
        const semana = diaDaSemana(dia);
        // "todo domingo", "toda segunda": o artigo segue o gênero do dia.
        const quando = alcance === 'todos' ? 'todo dia da semana'
          : alcance === 'uteis' ? 'todo dia útil'
          : alcance === 'semana' ? `${semana === 0 || semana === 6 ? 'todo' : 'toda'} ${DIAS_LONGOS[semana]}`
            : `${DIAS_CURTOS[semana]} ${rotuloDia(dia)}`;
        notificar.current(
          `${ligar ? 'Horário liberado' : 'Horário removido'}: ${quando}, ${paraHora(deMin)} - ${fimEscrito}`,
          false, 'success',
          // O desfazer é calado: senão cada desfazer abriria outro aviso com
          // outro desfazer, e a pessoa fica presa num vaivém.
          () => aplicarRef.current(dia, deMin, ateMin, !ligar, alcance, true),
        );
      }
    } catch (e) {
      // O bloco já volta sozinho quando a pendência cai; o que faltava era
      // dizer que não salvou, em vez de deixar a cor voltar em silêncio.
      notificar.current(`Não foi possível salvar: ${(e as Error).message}. O horário voltou como estava.`, true);
    } finally {
      setPendentes(p => p.filter(x => x.id !== id));
    }
  }, [alvoEdicao, buscar]);
  aplicarRef.current = aplicar;
  const aplicarComRepeticao = aplicar;

  const acaoDoDia = useCallback(async (dia: string, corpo: Record<string, unknown>) => {
    if (!alvoEdicao) return;
    try {await mandar({...corpo, memberId: alvoEdicao, data: dia}); limparCache(); await buscar();}
    catch (e) {notificar.current((e as Error).message, true);}
  }, [alvoEdicao, buscar]);

  /**
   * Horas ainda LIVRES no que está na tela.
   *
   * Eram "horas liberadas": a soma crua das janelas de todo mundo que vinha
   * na resposta. Com seis closers na lista (quatro reais e duas contas de
   * auditoria que não deviam estar lá), ela dizia 151,5 h enquanto cada
   * closer mostrava 26 — ninguém reconhecia aquele número.
   *
   * Agora a conta é a mesma dos cards de escolha: só os closers que a grade
   * está mostrando, descontando o que já tem call em cima e o que já passou.
   * Número que a pessoa consegue conferir olhando a tela.
   */
  const horasLiberadas = useMemo(() => {
    if (!d) return 0;
    const dosQuaisSomar = alvoEdicao ? [alvoEdicao] : closersVisiveis.map(c => c.id);
    const diasNaTela = Object.keys(d.janelasPorDia).filter(dia => dia >= de && dia <= ate);
    const quando = agora || Date.now();
    return dosQuaisSomar.reduce((total, id) => {
      const closer = d.closers.find(c => c.id === id) ?? {id, nome: ''};
      return total + resumirCloser(closer, diasNaTela, d.janelasPorDia, d.ocupacao, quando, d.hoje).minutosLivres;
    }, 0) / 60;
  }, [d, de, ate, alvoEdicao, closersVisiveis, agora]);

  /**
   * "VER TODOS JUNTOS": os horários somados dos closers, para a tela de
   * escolha. Só o SDR puro a vê, e só enquanto está escolhendo — o dono tem o
   * filtro de caixas de seleção, e o closer vê a própria agenda.
   *
   * Sai dos MESMOS dados que a grade já carregou (`janelasPorDia` e
   * `ocupacao`): nenhuma rota nova, nenhuma ida a mais ao servidor. Consultar
   * o servidor por tela é o que derrubou o D1 em 20/11.
   */
  const todosJuntos = useMemo(() => {
    /* `agora` nasce ZERO e só vira relógio depois de montado, para o servidor
       e o navegador não desenharem horas diferentes. Sem ele a conta ofereceria
       horário que já passou, então o primeiro quadro não tem lista — e a aba
       "Ver todos juntos" só aparece quando há o que mostrar. */
    if (!d || !escolhendo || !agora) return [];
    const diasNaTela = Object.keys(d.janelasPorDia).filter(dia => dia >= de && dia <= ate).sort();
    return horariosDeTodos({
      dias: diasNaTela, closers: d.closers, janelasPorDia: d.janelasPorDia,
      ocupacao: d.ocupacao, duracao: DURACAO, instante, agora,
    });
  }, [d, escolhendo, de, ate, agora]);

  /* Que dia é hoje, UMA vez por render: o servidor manda em `d.hoje` (fuso de
     Brasília, que é o da operação) e a máquina só responde enquanto a resposta
     não chegou. */
  const hojeDaTela = d?.hoje ?? hojeBr();

  const titulo = vista === 'mes'
    ? `${MESES[Number(foco.slice(5, 7)) - 1]} de ${foco.slice(0, 4)}`
    : vista === 'dia'
      ? `${DIAS_CURTOS[diaDaSemana(foco)]}, ${rotuloDia(foco)}`
      : `${rotuloDia(de)} a ${rotuloDia(ate)}`;

  /* A data por extenso, como num calendário de verdade: "24 de novembro de
     2026" no dia, "novembro de 2026" na semana e no mês. O intervalo
     ("22/11 a 28/11") passou para baixo, pequeno, porque o que a pessoa
     procura primeiro é o mês. */
  const mesAno = `${MESES[Number(foco.slice(5, 7)) - 1]} de ${foco.slice(0, 4)}`;
  const tituloGrande = vista === 'dia' ? `${Number(foco.slice(8))} de ${mesAno}` : mesAno;

  /* Escolhendo o closer, a Agenda é uma LISTA, e lista rola com a página.
     A caixa de altura fixa (`.page-agenda`, 100dvh e overflow escondido) é
     da grade, que tem a rolagem dela; com os cards dentro dela, no celular
     o quinto closer em diante ficava cortado e o arrasto do SDR movia a
     página inteira no repique do iPhone (15/12). */
  return <div className={`cal${escolhendo ? ' cal-escolhendo' : ''}`}>
    {/* A barra de cima: uma linha, tudo o que se usa todo dia. */}
    <div className="cal-topo">
      <div className="cal-nav">
        {/* Antes de escolher o closer, "Hoje", as setas, o mês e a visão não
            têm sobre o que agir: a tela é uma lista de pessoas. Eles entram
            junto com a agenda. */}
        {/* O botão do painel lateral só existe para quem TEM painel lateral: o
            dono e o closer. Para o SDR ele era um segundo ícone de menu na
            tela — um embaixo do outro, com o do cabeçalho do CRM — que não
            fazia nada, porque a lateral nunca é desenhada para ele. */}
        {!escolhendo && !souSdrPuro && <button className="icon-btn cal-recolher" aria-pressed={lateral}
          aria-label={lateral ? 'Recolher o painel lateral' : 'Mostrar o painel lateral'}
          title={lateral ? 'Recolher o painel lateral' : 'Mostrar o painel lateral'}
          onClick={() => setLateral(v => !v)}><Menu size={19} /></button>}
        {closerAtual && souSdrPuro
          ? <span className="cal-de-quem">
            <i style={{background: `var(--closer-${corDoCloser(closerAtual.id)})`}}>{iniciaisDe(closerAtual.nome)}</i>
            <strong>Agenda de {closerAtual.nome}</strong>
            {/* "TODOS OS CLOSERS", E NÃO "TROCAR".
                Era um botãozinho escrito "Trocar", e o SDR não reconhecia
                como a saída: "trocar" não diz para onde se vai, e ao lado de
                "Agenda de Fulano" parece que vai trocar outra coisa. Agora o
                rótulo é o DESTINO, com a seta de voltar na frente — e ele tem
                tamanho de botão de verdade, porque é o caminho mais usado
                desta tela. Em 390px o rótulo encurta para "Todos" pelo CSS,
                que é o que cabe sem empurrar o nome do closer para fora; o
                nome acessível continua inteiro. */}
            <button type="button" className="cal-trocar" aria-label="Ver todos os closers"
              onClick={() => escolherCloser('')}>
              <ArrowLeft size={14} /><span className="longo">Todos os closers</span><span className="curto">Todos</span>
            </button>
          </span>
          : <strong className="cal-marca">Agenda</strong>}
        {/* Hoje, as setas e a data numa caixa própria: no celular ela é a
            SEGUNDA linha da barra. Soltas, elas disputavam a linha com
            "Trocar closer" e o resultado em 390px era um texto por cima do
            outro, com a data cortada. */}
        {!escolhendo && <div className="cal-nav-datas">
          <button className="btn cal-hoje" onClick={() => setFoco(hojeBr())}>Hoje</button>
          <button className="icon-btn" aria-label="Anterior" onClick={() => andar(-1)}><ChevronLeft size={18} /></button>
          <button className="icon-btn" aria-label="Próximo" onClick={() => andar(1)}><ChevronRight size={18} /></button>
          <h2 className="cal-data">{tituloGrande}</h2>
          {vista !== 'mes' && <span className="cal-intervalo">{titulo}</span>}
        </div>}
      </div>
      <div className="cal-acoes">
        {editando && vista !== 'mes' && <span className="cal-dica" title="Clique num horário para liberar; arraste para marcar a faixa.">
          <Repeat size={13} />Clique num horário para liberar
        </span>}
        {/* O histórico não depende de estar editando: o dono com "todos os
            closers" no filtro é justamente quem precisa ver quem mexeu em
            qual agenda. Só o SDR, que não mexe em disponibilidade, fica de
            fora. */}
        {!escolhendo && !souSdrPuro && <button type="button" className="icon-btn cal-hist-abrir"
          aria-label="Histórico da agenda" title="Histórico da agenda"
          onClick={() => setHistorico(true)}><History size={18} /></button>}
        {!escolhendo && <div className="select-wrap cal-vista-escolha">
          <select aria-label="Visualização" value={vista} onChange={e => setVista(e.target.value as 'dia' | 'semana' | 'mes')}>
            <option value="dia">Dia</option>
            <option value="semana">Semana</option>
            <option value="mes">Mês</option>
          </select>
        </div>}
      </div>
    </div>

    {/* A coluna da esquerda é de quem compara agendas: o dono, e o closer
        olhando a própria semana. O SDR escolhe uma pessoa e marca uma call —
        para ele o mini calendário e o resumo tiravam largura dos cards e da
        grade sem responder nada. */}
    <div className={`cal-corpo${lateral && !souSdrPuro ? '' : ' sem-lateral'}`}>
      {lateral && !souSdrPuro && <aside className="cal-lateral">
        {/* A ação principal da tela, em cima de tudo: para o closer é liberar
            horário; para quem marca call, agendar. */}
        <button className="cal-acao-principal" onClick={() => {
          /* Sem horário escolhido não há o que gravar: o botão ensina o
             gesto em vez de abrir um formulário vazio. */
          if (editando) notificar.current('Clique num horário na grade para liberar. Arraste para marcar uma faixa inteira.');
          else onAgendar({closerId: closerFiltro || closersVisiveis[0]?.id || '', start: ''});
        }}>
          <Plus size={19} />{editando ? 'Liberar horário' : 'Agendar call'}
        </button>

        <MiniCalendario foco={foco} onEscolher={dia => {setFoco(dia); if (vista === 'mes') setVista('dia');}}
          comCall={new Set((d?.calls ?? []).map(c => diaBrDoISO(c.start)))} hoje={d?.hoje ?? hojeBr()} />

        {/* Quem aparece na grade. Para o dono e o SDR é uma lista de closers
            com caixa de seleção colorida — a mesma cor do bloco da call dele.
            Para o closer é só a dele, e não há o que escolher. */}
        {/* As caixas de seleção são do DONO, que compara times. Para o SDR
            elas eram a tela inteira desmarcada, sem nada na grade: ele já
            escolheu de quem é a agenda, e é a dela que está na frente. */}
        {!!d && !souSdrPuro && <div className="cal-pessoas">
          <h3>{d.souCloser && !d.souDono ? 'Minha agenda' : 'Closers'}</h3>
          {d.souCloser && !d.souDono
            ? <label className="cal-pessoa"><input type="checkbox" checked readOnly /><i style={{background: 'var(--cal-cor)'}} />Minha agenda</label>
            : d.closers.map((c, i) => <label className="cal-pessoa" key={c.id}>
              <input type="checkbox" checked={!ocultos.includes(c.id)} onChange={() =>
                setOcultos(x => x.includes(c.id) ? x.filter(y => y !== c.id) : [...x, c.id])} />
              <i style={{background: `var(--closer-${i % 6})`}} />{c.nome}
            </label>)}
        </div>}

        {/* No lugar do vazio embaixo do mini calendário, o que a pessoa
            perguntaria olhando a semana. */}
        {!!d && <p className="cal-resumo">
          <b>{vista === 'dia' ? 'Neste dia' : vista === 'semana' ? 'Esta semana' : 'Neste mês'}</b>
          {horasLiberadas > 0 ? `${horasLiberadas.toLocaleString('pt-BR', {maximumFractionDigits: 1})} h livres` : 'nenhum horário livre'}
          {' · '}{d.calls.length === 1 ? '1 call marcada' : `${d.calls.length} calls marcadas`}
        </p>}
      </aside>}

      {carregando && !d ? <p className="cal-carregando"><LoaderCircle className="spin" size={15} />carregando…</p>
        : escolhendo
          ? <EscolhaDoCloser cor={corDoCloser} onEscolher={escolherCloser}
            resumos={(d?.closers ?? []).map(c => resumirCloser(
              c, Object.keys(d?.janelasPorDia ?? {}).sort(),
              d?.janelasPorDia ?? {}, d?.ocupacao ?? [], agora || Date.now(), hojeDaTela))}
            hoje={hojeDaTela}
            todos={todosJuntos}
            /* Marcar da visão somada cai no MESMO cartão de confirmação das
               pílulas da grade: dois caminhos para a mesma call não podem
               gravar por códigos diferentes. */
            onMarcar={(closerId, start, caixa) => {
              setLeadNovo('');
              setCall({
                closerId, start, duracao: DURACAO,
                caixa: {left: caixa.left, top: caixa.top, width: caixa.width, height: caixa.height},
                closerNome: (d?.closers ?? []).find(c => c.id === closerId)?.nome ?? 'o closer',
              });
            }} />
        : vista === 'mes'
          ? <GradeMes dias={dias} dados={d} foco={foco} onDia={dia => {setFoco(dia); setVista('dia');}} corDoCloser={corDoCloser} />
          : <GradeHoras
            dias={dias} dados={d} closersVisiveis={closersVisiveis} closerDaTela={alvoEdicao || closerFiltro}
            inicioGrade={inicioGrade} linhas={linhas}
            agora={agora} corDoCloser={corDoCloser} onAbrirLead={onAbrirLead} onAgendar={onAgendar}
            editando={editando} alvoEdicao={alvoEdicao} pendentes={pendentes} pulso={pulso} pedir={setPedido}
            provisorio={pedido && pedido.ligar ? pedido : null} acaoDoDia={acaoDoDia}
            aoEscolherHorario={({closerId, start, caixa}) => {
              setLeadNovo('');
              setCall({
                closerId, start, caixa, duracao: DURACAO,
                closerNome: (d?.closers ?? []).find(c => c.id === closerId)?.nome ?? 'o closer',
              });
            }} />}
    </div>

    {call && <CartaoConfirmarCall
      pedido={call} leads={leads} cor={corDoCloser(call.closerId)} salvando={marcando}
      leadInicial={leadNovo}
      onCancelar={() => setCall(null)}
      onNovoLead={() => {
        /* Guarda a call enquanto o cadastro abre; quando o lead nascer, o
           cartão volta com ELE JÁ ESCOLHIDO — sem obrigar o SDR a achar o
           horário de novo na grade e sem procurar na busca o nome que ele
           acabou de digitar. O id vinha no callback desde sempre e era
           descartado aqui. */
        const retomar = call;
        setCall(null);
        onNovoLead(dealId => {setLeadNovo(dealId); setCall(retomar);});
      }}
      onConfirmar={async ({dealId, notes}) => {
        setMarcando(true);
        const deuCerto = await onMarcarCall({dealId, closerId: call.closerId, start: call.start, notes});
        setMarcando(false);
        if (deuCerto) setCall(null);
      }} />}

    {historico && <HistoricoDaAgenda
      hoje={hojeBr()}
      mandar={mandar}
      notificar={(texto, erro) => notificar.current(texto, erro ?? false, erro ? undefined : 'success')}
      aoDesfazer={async () => {limparCache(); await buscar();}}
      onFechar={() => setHistorico(false)} />}

    {pedido && <CartaoHorario
      pedido={{...pedido, closer: nomeDoAlvo}}
      repeticao={repeticao} setRepeticao={setRepeticao}
      onFechar={() => setPedido(null)}
      onSalvar={({de: inicio, ate: fim, bloquear}) => {
        const p = pedido;
        setPedido(null);
        void aplicarComRepeticao(p.dia, inicio, fim, !bloquear, bloquear ? 'nao' : repeticao);
      }}
      onRemover={({de: inicio, ate: fim}) => {
        const p = pedido;
        setPedido(null);
        void aplicarComRepeticao(p.dia, inicio, fim, false, repeticao);
      }} />}
  </div>;
}

// ---------------------------------------------------------------------------
function MiniCalendario({foco, onEscolher, comCall, hoje}: {
  foco: string; onEscolher: (d: string) => void; comCall: Set<string>; hoje: string;
}) {
  const [aberto, setAberto] = useState(false);
  const primeiro = `${foco.slice(0, 7)}-01`;
  const comeco = inicioDaSemana(primeiro);
  const celulas = Array.from({length: 42}, (_, i) => somaDias(comeco, i));
  const mesAtual = foco.slice(0, 7);

  return <aside className={`cal-mini ${aberto ? 'aberto' : ''}`}>
    <button className="cal-mini-toggle" aria-expanded={aberto} onClick={() => setAberto(v => !v)}>
      <CalendarDays size={15} />{MESES[Number(foco.slice(5, 7)) - 1]} de {foco.slice(0, 4)}
    </button>
    <div className="cal-mini-grade">
      {DIAS_CURTOS.map(x => <span key={x} className="cal-mini-cabeca">{x[0].toUpperCase()}</span>)}
      {celulas.map(dia => <button key={dia}
        className={`cal-mini-dia${dia === foco ? ' escolhido' : ''}${dia === hoje ? ' hoje' : ''}${dia.slice(0, 7) !== mesAtual ? ' fora' : ''}`}
        onClick={() => onEscolher(dia)}>
        {Number(dia.slice(8))}
        {comCall.has(dia) && <i aria-hidden="true" />}
      </button>)}
    </div>
  </aside>;
}

// ---------------------------------------------------------------------------
/** O arrasto em curso: em que dia, de onde saiu, onde está e o que ele faz. */
type Arrasto = {dia: string; ancora: number; atual: number; ligar: boolean};

function GradeHoras({dias, dados, closersVisiveis, closerDaTela, inicioGrade, linhas, agora, corDoCloser, onAbrirLead, onAgendar,
  editando, alvoEdicao, pendentes, pulso, pedir, provisorio, acaoDoDia, aoEscolherHorario}: {
  dias: string[]; dados: Dados | null; closersVisiveis: {id: string; nome: string}[];
  /** De quem é a agenda em foco. Vazio quer dizer "todos os closers visíveis". */
  closerDaTela: string;
  inicioGrade: number; linhas: number; agora: number; corDoCloser: (id: string) => number;
  onAbrirLead: (id: string) => void; onAgendar: (d: {closerId: string; start: string}) => void;
  editando: boolean; alvoEdicao: string; pendentes: Pendente[];
  pulso: {dia: string; de: number; ate: number; id: number} | null;
  /** Monta o pedido de confirmação. Quem grava é o cartão. */
  pedir: (p: Pedido) => void;
  /** O SDR escolheu um horário: abre a confirmação da call. */
  aoEscolherHorario: (dados: {closerId: string; start: string; caixa: {left: number; top: number; width: number; height: number}}) => void;
  /** O horário escolhido que ainda não foi salvo, desenhado na grade. */
  provisorio: Pedido | null;
  acaoDoDia: (dia: string, corpo: Record<string, unknown>) => void;
}) {
  const rolagem = useRef<HTMLDivElement>(null);
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  /* O arrasto vive também numa ref porque quem fecha o gesto é um ouvinte da
     janela: se ele dependesse do estado, um clique rápido demais (apertar e
     soltar antes do React desenhar de novo) soltava com o ouvinte ainda não
     registrado e a marcação ficava presa na tela, sem nunca ir para o banco. */
  const arrastoRef = useRef<Arrasto | null>(null);
  const porArrasto = (a: Arrasto | null) => {arrastoRef.current = a; setArrasto(a);};
  const arrastando = useRef(false);
  /* Onde o popover se ancora: o retângulo do bloco no instante do gesto. */
  const caixaDoGesto = useRef<{left: number; top: number; width: number; height: number} | null>(null);
  const pressLongo = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [menuDia, setMenuDia] = useState<string | null>(null);
  const [abriu, setAbriu] = useState(false);

  /* A grade mostra as 24 horas, mas ninguém quer começar o dia à meia-noite:
     ela abre rolada nas 07h. Uma vez só — rolar de novo a cada resposta da API
     jogaria a pessoa de volta para cima no meio da edição.

     Meia faixa a menos, e não exatamente nas 07h: o rótulo da hora é desenhado
     em cima da linha dela, então parar o rolo bem na linha das 07h deixava
     "07:00" cortado ao meio na borda de cima — o print do iPhone mostrou o
     número pela metade. Recuar meia faixa põe o rótulo inteiro na tela e não
     muda onde o dia começa. */
  /* `useLayoutEffect`, e não `useEffect`: ESTE É O BUG DE 24/11.
     
     Com o efeito assíncrono, a grade era PINTADA à meia-noite e só depois
     saltava para as 07h. Quem já estava com o cursor sobre a tela via o
     conteúdo correr 459px por baixo do ponteiro — e o clique caía num
     quadrinho seis horas e meia adiante do que a pessoa tinha mirado. Foi
     assim que um clique em "seg 02:30" removeu "11:30 - 12:00", e foi assim
     que apareceram catorze exceções em horários que ninguém escolheu.

     O layout effect roda depois do layout e ANTES da pintura: a primeira
     imagem que chega aos olhos já está na posição certa, e nada se move
     debaixo do ponteiro. A dependência de `dados` continua necessária porque
     a caixa de rolagem só existe depois da primeira resposta da API. */
  /**
   * Em que minuto a grade abre rolada.
   *
   * Nas 07h, e depois das 08h uma hora antes de agora: quem abre a agenda às
   * 16h quer ver as 16h, não o café da manhã.
   *
   * **Menos quando não há nada para ver ali.** Quem atende só de madrugada, ou
   * só de manhã cedo, tinha a agenda aberta num pedaço vazio do dia: a grade
   * mostrava 07h em diante, o horário estava às 04h ou às 02h, acima da
   * borda, e o SDR concluía que o closer não tem horário nenhum. Então a
   * regra é a mais simples que resolve os dois casos: se nenhuma faixa aparece
   * no pedaço que a grade mostraria, ela abre no primeiro horário que EXISTE.
   *
   * O teto de 22:00 que havia aqui saiu junto: ele era da mesma família de
   * números cravados que decidia pelo closer a que hora ele atende.
   */
  const {faixas, aberturaDaGrade} = useMemo(() => {
    const fimGrade = inicioGrade + linhas * PASSO;
    const comum = Math.max(minutos(ABRE_EM), Math.min(agoraEmMinutos() - 60, fimGrade - 2 * 60));
    const todas: {de: number; ate: number}[] = [];
    if (dados) {
      for (const dia of dias) {
        for (const c of closersVisiveis) {
          for (const j of dados.janelasPorDia[dia]?.[c.id] ?? []) {
            todas.push({de: minutos(j.inicio), ate: minutos(j.fim)});
          }
        }
      }
    }
    if (!dados || !todas.length) return {faixas: todas, aberturaDaGrade: comum};
    /* Umas sete horas é o que cabe na altura da grade na maioria das telas.
       Não precisa ser exato: a conta só decide ENTRE duas aberturas, e errar
       por uma faixa de meia hora dá na mesma em qualquer das duas. */
    const alturaVisivel = 7 * 60;
    const apareceAlgo = todas.some(f => f.de < comum + alturaVisivel && f.ate > comum);
    return {faixas: todas, aberturaDaGrade: apareceAlgo ? comum : Math.min(...todas.map(f => f.de))};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, inicioGrade, linhas, dias.join('|'), closersVisiveis.map(c => c.id).join('|')]);

  useLayoutEffect(() => {
    if (abriu || !rolagem.current || !dados) return;
    const linha = ((aberturaDaGrade - inicioGrade) / PASSO) * ALTURA;
    rolagem.current.scrollTop = Math.max(0, linha - ALTURA / 2);
    setAbriu(true);
  }, [abriu, inicioGrade, dados, aberturaDaGrade]);

  /**
   * TROCOU DE DIA e a tela ficou sem nada à vista? Rola para onde há horário.
   *
   * A grade é a MESMA caixa de rolagem quando se anda de dia em dia, então a
   * posição de ontem segue valendo hoje — e o SDR que abria a quarta de um
   * closer que atende das 00h às 03h via a coluna vazia, com a faixa acima da
   * borda. Era o mesmo defeito da abertura, uma seta depois.
   *
   * A condição NÃO é "mudou de dia": é "o que está na tela não tem horário
   * nenhum". Rolar a cada troca jogaria de volta para cima quem está editando
   * de propósito num pedaço vazio do dia.
   */
  const ondeEstamos = dias.join('|');
  const ultimoLugar = useRef('');
  useEffect(() => {
    const el = rolagem.current;
    if (!el || !dados || !abriu || ondeEstamos === ultimoLugar.current) return;
    ultimoLugar.current = ondeEstamos;
    /* CARTÃO ABERTO NÃO SE MEXE. A rolagem da grade FECHA o cartão (é ela que
       move o quadrinho de baixo, então o cartão ancorado nele perderia o
       lugar), e um gesto da pessoa pode trocar o dia em curso — trocar de
       closer no filtro, por exemplo. Rolar aqui fecharia o cartão que ela
       acabou de abrir, e o clique dela viraria nada. */
    if (document.querySelector('.cal-cartao, .cal-confirmar')) return;
    const deVista = inicioGrade + (el.scrollTop / ALTURA) * PASSO;
    const ateVista = deVista + (el.clientHeight / ALTURA) * PASSO;
    if (faixas.some(f => f.de < ateVista && f.ate > deVista)) return;
    el.scrollTop = Math.max(0, ((aberturaDaGrade - inicioGrade) / PASSO) * ALTURA - ALTURA / 2);
  }, [ondeEstamos, dados, abriu, aberturaDaGrade, inicioGrade, faixas]);

  /* Enquanto o dedo arrasta uma faixa, a grade não pode rolar junto. O
     `touch-action` da folha de estilo é lido no começo do gesto, quando ainda
     não se sabe se é rolagem ou marcação, então quem cancela é este ouvinte —
     e ele precisa de `passive: false` para o `preventDefault` valer. */
  useEffect(() => {
    const el = rolagem.current;
    if (!el) return;
    const segurar = (e: TouchEvent) => {if (arrastando.current) e.preventDefault();};
    el.addEventListener('touchmove', segurar, {passive: false});
    return () => el.removeEventListener('touchmove', segurar);
  }, []);

  /* O arrasto segue a POSIÇÃO do ponteiro, e não o `onPointerEnter` de cada
     quadrinho.

     Com o botão do mouse apertado, o React deixa de entregar o `onPointerEnter`
     dos blocos seguintes — o evento nativo chega ao elemento (dá para ver com
     um ouvinte cru), mas o manipulador do React não é chamado. O resultado era
     um arrasto que marcava só o bloco onde começou: a pessoa arrastava das
     14h às 15h30 e o cartão abria com meia hora.
     Aqui, enquanto o arrasto existe, um único ouvinte de `pointermove` pergunta
     QUEM está embaixo do ponteiro e lê o dia e o minuto do próprio bloco. Uma
     chamada por movimento, sem depender de qual evento sintético o framework
     resolve despachar — e serve igual para o dedo e para o mouse. */
  useEffect(() => {
    if (!arrasto) return;
    const mover = (e: PointerEvent) => {
      if (!arrastando.current) return;
      const alvo = document.elementFromPoint(e.clientX, e.clientY);
      const bloco = (alvo as HTMLElement | null)?.closest<HTMLElement>('.cal-bloco[data-min]');
      if (!bloco) return;
      const dia = bloco.dataset.dia, m = Number(bloco.dataset.min);
      if (!dia || !Number.isFinite(m)) return;
      entrar(dia, m);
    };
    window.addEventListener('pointermove', mover);
    return () => window.removeEventListener('pointermove', mover);
    // `entrar` lê tudo de refs: não precisa entrar nas dependências.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!arrasto]);

  /* Soltar o ponteiro em QUALQUER lugar fecha o arrasto: quem arrasta até fora
     da grade e solta lá espera que a faixa tenha sido marcada. */
  useEffect(() => {
    const soltar = () => {
      const a = arrastoRef.current;
      if (!a) return;
      porArrasto(null);
      arrastando.current = false;
      const de = Math.min(a.ancora, a.atual), ate = Math.max(a.ancora, a.atual) + PASSO;
      // O arrasto abre a confirmação com a FAIXA inteira, não com o bloco em
      // que o dedo parou.
      const caixa = caixaDoGesto.current ?? {left: 0, top: 0, width: 0, height: 0};
      /* CLIQUE SOLTO TAMBÉM LIBERA O TAMANHO DA CALL.
         No mouse, apertar já abre um arrasto: um clique chega aqui como uma
         faixa de MEIA HORA, e meia hora não recebe uma call de uma hora —
         ninguém consegue marcar nela e nada na tela diz por quê. Arrasto de
         verdade (dois blocos ou mais) continua valendo pelo que foi arrastado.
         Isto tem de estar nos DOIS caminhos porque um clique de mouse passa
         pelos dois: por este ouvinte e pelo `onClick` do bloco. */
      const umBlocoSo = ate - de === PASSO;
      pedir({dia: a.dia, de, ate: umBlocoSo && a.ligar ? de + DURACAO : ate, ligar: a.ligar, caixa});
    };
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
    return () => {window.removeEventListener('pointerup', soltar); window.removeEventListener('pointercancel', soltar);};
  }, [pedir]);

  useEffect(() => () => {if (pressLongo.current) clearTimeout(pressLongo.current);}, []);

  if (!dados) return null;
  // Ponteiro já estreitado: as funções abaixo são declarações içadas, e o
  // compilador não leva a guarda acima para dentro delas.
  const dd = dados;
  const horas = Array.from({length: linhas}, (_, i) => paraHora(inicioGrade + i * PASSO));
  const hojeStr = dados.hoje;
  const minutosAgora = (() => {
    const agoraBr = new Date(agora - 3 * 3_600_000).toISOString();
    return Number(agoraBr.slice(11, 13)) * 60 + Number(agoraBr.slice(14, 16));
  })();

  /** Onde um instante cai na coluna, em pixels. */
  const topo = (m: number) => ((m - inicioGrade) / PASSO) * ALTURA;

  /** O bloco está disponível? Vale o que o banco diz, depois o que está indo. */
  function disponivel(dia: string, m: number) {
    let ligado = editando
      ? (dd.janelasPorDia[dia]?.[alvoEdicao] ?? []).some(j => m >= minutos(j.inicio) && m < minutos(j.fim))
      : closersVisiveis.some(c => (dd.janelasPorDia[dia]?.[c.id] ?? []).some(j => m >= minutos(j.inicio) && m < minutos(j.fim)));
    for (const p of pendentes) if (p.dia === dia && m >= p.de && m < p.ate) ligado = p.ligar;
    if (arrasto && arrasto.dia === dia) {
      const de = Math.min(arrasto.ancora, arrasto.atual), ate = Math.max(arrasto.ancora, arrasto.atual) + PASSO;
      if (m >= de && m < ate) ligado = arrasto.ligar;
    }
    return ligado;
  }

  /* Uma faixa de horário é desenhada como UM bloco, e não como seis
     quadrinhos colados: o closer marca "das 14 às 17", não doze meias horas.
     Quem é a primeira e a última meia hora de cada faixa decide o canto
     arredondado e onde entra o rótulo. */
  const comecaFaixa = (dia: string, m: number) => !disponivel(dia, m - PASSO);
  const terminaFaixa = (dia: string, m: number) => !disponivel(dia, m + PASSO);
  /** Onde a faixa que contém este bloco começou. */
  function inicioDaFaixa(dia: string, m: number) {
    let ini = m;
    for (let i = 0; i < 48 && disponivel(dia, ini - PASSO); i += 1) ini -= PASSO;
    return ini;
  }
  /** Até onde a faixa vai, para o rótulo dizer "14:00 - 15:30". */
  function fimDaFaixa(dia: string, m: number) {
    let fim = m + PASSO;
    // Teto de segurança: a grade tem 48 blocos, e um laço solto aqui
    // congelaria a aba.
    for (let i = 0; i < 48 && disponivel(dia, fim); i += 1) fim += PASSO;
    return fim;
  }
  const noPulso = (dia: string, m: number) =>
    !!pulso && pulso.dia === dia && m >= pulso.de && m < pulso.ate;
  /* O bloco provisório: aparece no mesmo instante em que o cartão abre, para
     a pessoa ver ONDE vai ficar o horário enquanto preenche. Sai junto com o
     cartão se ela fechar sem salvar. */
  const noProvisorio = (dia: string, m: number) =>
    !!provisorio && provisorio.dia === dia && m >= provisorio.de && m < provisorio.ate;

  /**
   * Os horários que dá para marcar num dia.
   *
   * Um por call que CABE INTEIRA na faixa disponível — a call do CRM tem uma
   * hora, então uma faixa de 14h às 19h rende cinco: 14:00, 15:00, 16:00,
   * 17:00 e 18:00. Fora: o que já passou (com quinze minutos de folga, que é
   * o tempo de alguém atender) e o que já tem call em cima.
   */
  /* OS HORÁRIOS SAEM DE `horariosQueCabem`, a fonte única — a MESMA que a mini
     agenda do modal de marcar call usa. Enquanto eram duas contas parecidas em
     dois arquivos, elas divergiam: aqui de hora em hora, lá de meia em meia, e
     o mesmo closer oferecia horários diferentes em duas telas do mesmo CRM. */
  const slotsDoDia = (dia: string) => horariosQueCabem({
    data: dia,
    porMembro: closersVisiveis.map(c => ({memberId: c.id, janelas: dd.janelasPorDia[dia]?.[c.id] ?? []})),
    ocupacao: dd.ocupacao, duracao: DURACAO, instante, agora: agora || Date.now(),
  });

  function comecar(dia: string, m: number, toque: boolean, alvo?: HTMLElement) {
    const ligar = !disponivel(dia, m);
    if (alvo) {
      const r = alvo.getBoundingClientRect();
      caixaDoGesto.current = {left: r.left, top: r.top, width: r.width, height: r.height};
    }
    if (!toque) {
      // No mouse o arrasto começa no próprio apertar: um clique é um arrasto
      // de um bloco só.
      arrastando.current = true;
      porArrasto({dia, ancora: m, atual: m, ligar});
      return;
    }
    /* No toque, apertar pode ser o começo de uma rolagem. Então o toque curto
       marca um bloco ao soltar, e só o toque LONGO vira arrasto de faixa. */
    pressLongo.current = setTimeout(() => {
      pressLongo.current = null;
      arrastando.current = true;
      porArrasto({dia, ancora: m, atual: m, ligar});
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(12);
    }, 280);
  }

  function entrar(dia: string, m: number) {
    const a = arrastoRef.current;
    if (!arrastando.current || !a || a.dia !== dia) return;
    porArrasto({...a, atual: m});
  }

  function soltarNoBloco(dia: string, m: number, alvo: HTMLElement) {
    if (pressLongo.current) {clearTimeout(pressLongo.current); pressLongo.current = null;}
    /* Toque curto ou clique: abre a confirmação deste bloco. O arrasto,
       quando houve, é resolvido pelo ouvinte de `pointerup` da janela. */
    if (arrastando.current) return;
    const r = alvo.getBoundingClientRect();
    const ligar = !disponivel(dia, m);
    /* UM CLIQUE LIBERA O TAMANHO DA CALL, não meia hora.
       Meia hora não recebe uma call de uma hora: o closer clicava, via o bloco
       azul na agenda dele e ninguém conseguia marcar — sem erro e sem aviso. Foi
       o que aconteceu em 02/12 com a quarta das 22:00 às 22:30. Quem quiser mais
       arrasta; quem quiser menos muda no seletor do cartão, que avisa quando a
       faixa fica curta demais.
       TIRAR continua sendo de meia em meia hora: o clique em cima do verde
       oferece "esta meia hora" e "a faixa toda", e mirar uma hora para remover
       apagaria mais do que o quadrinho apontado. */
    pedir({
      dia, de: m, ate: m + (ligar ? DURACAO : PASSO), ligar,
      // Clicou dentro do verde: a confirmação oferece tirar só esta meia hora
      // ou a faixa inteira, que é o que normalmente se quer.
      faixa: ligar ? undefined : {de: inicioDaFaixa(dia, m), ate: fimDaFaixa(dia, m)},
      caixa: {left: r.left, top: r.top, width: r.width, height: r.height},
    });
  }

  return <div className={`cal-grade${editando ? ' editando' : ''}`} style={{['--bloco' as string]: `${ALTURA}px`}} ref={rolagem}>
    <div className="cal-horas">
      {/* O fuso fica no canto, como em qualquer calendário: a agenda é de
          Brasília e quem está em outro fuso precisa saber. */}
      <span className="cal-canto">GMT-3</span>
      {/* O rótulo é ancorado NA LINHA da hora, como no Google Agenda: ele
          mora num elemento absoluto que sobe meia altura de texto sobre a
          borda do bloco. Antes era texto solto empurrado por um `translateY`
          fixo, e sobrava no meio da meia hora anterior. */}
      {horas.map(h => <span key={h} className="cal-hora">{h.endsWith(':00') ? <b>{h}</b> : null}</span>)}
    </div>

    <div className="cal-colunas" style={{gridTemplateColumns: `repeat(${dias.length}, minmax(0,1fr))`}}>
      {dias.map(dia => {
        const ehHoje = dia === hojeStr;
        /* As calls seguem DE QUEM É A AGENDA que está na tela.
           O SDR vê as calls dos leads dele, em qualquer closer — e elas
           continuavam desenhadas depois de ele trocar de closer: a tela dizia
           "Agenda de Auditoria Closer Dois" com as três calls do Closer Um em
           cima, fazendo a agenda de quem estava livre parecer cheia. */
        const callsDoDia = dados.calls.filter(c => diaBrDoISO(c.start) === dia
          && (!closerDaTela || c.closerId === closerDaTela));
        const bloqueado = dados.excecoes.some(e => e.memberId === alvoEdicao && e.data === dia && e.tipo === 'bloqueado' && !e.inicio);
        // Dia que já acabou: fundo mais escuro, para a semana se ler de
        // relance sem precisar procurar onde está hoje.
        const diaPassado = dia < hojeStr;
        return <div key={dia} className={`cal-coluna${ehHoje ? ' hoje' : ''}${diaPassado ? ' passado' : ''}`}>
          <div className="cal-cabeca-dia">
            <span>{DIAS_CURTOS[diaDaSemana(dia)]}</span><strong>{Number(dia.slice(8))}</strong>
            {editando && <div className="cal-dia-menu">
              <button className="icon-btn" aria-label={`Opções de ${rotuloDia(dia)}`} aria-expanded={menuDia === dia}
                onClick={() => setMenuDia(x => x === dia ? null : dia)}><EllipsisVertical size={15} /></button>
              {menuDia === dia && <>
                <button className="cal-dia-fundo" aria-label="Fechar menu" onClick={() => setMenuDia(null)} />
                <div className="cal-dia-pop" role="menu">
                  <button role="menuitem" onClick={() => {setMenuDia(null); acaoDoDia(dia, bloqueado ? {acao: 'dia.liberar'} : {acao: 'excecao.criar', tipo: 'bloqueado'});}}>
                    {bloqueado ? <><LockOpen size={14} />Desbloquear o dia</> : <><Lock size={14} />Bloquear o dia</>}
                  </button>
                  <button role="menuitem" onClick={() => {setMenuDia(null); acaoDoDia(dia, {acao: 'dia.liberar'});}}>
                    <Repeat size={14} />Voltar à regra da semana
                  </button>
                </div>
              </>}
            </div>}
          </div>

          <div className="cal-pista">
            {/* fundo: cada bloco de 30 minutos */}
            {horas.map((h, i) => {
              const m = inicioGrade + i * PASSO;
              const dentro = disponivel(dia, m);
              const inicioISO = new Date(instante(dia, h)).toISOString();
              const ocupado = dados.ocupacao.some(o => {
                const i0 = Date.parse(o.start), f0 = i0 + o.duration * 60_000;
                const i1 = Date.parse(inicioISO), f1 = i1 + PASSO * 60_000;
                return i1 < f0 && f1 > i0 && (editando ? o.ownerId === alvoEdicao : closersVisiveis.some(c => c.id === o.ownerId));
              });
              const abre = dentro && comecaFaixa(dia, m);
              const fecha = dentro && terminaFaixa(dia, m);
              const classe = `cal-bloco${dentro ? ' disponivel' : ''}${ocupado ? ' ocupado' : ''}`
                + `${abre ? ' faixa-inicio' : ''}${fecha ? ' faixa-fim' : ''}${noPulso(dia, m) ? ' pulsa' : ''}`
                + `${noProvisorio(dia, m) ? ' provisorio' : ''}`;
              /* O rótulo vai no primeiro bloco da faixa e fala pela faixa
                 inteira: repeti-lo a cada meia hora empilharia "Disponível"
                 seis vezes na mesma coluna. */
              const rotulo = abre
                ? <span className="cal-livre-rotulo" aria-hidden="true">
                  <CalendarCheck size={15} />
                  <span><b>Disponível</b><small>{h} - {paraHora(fimDaFaixa(dia, m))}</small></span>
                </span>
                : null;

              if (editando) {
                /* Todo bloco é clicável aqui, e nenhum é `disabled`: botão
                   desabilitado herdava `cursor:wait` do tema e a grade inteira
                   parecia estar carregando quando o mouse passava por cima. */
                return <button key={h} type="button" className={`${classe} editavel`} aria-pressed={dentro}
                  data-hora={h}
                  aria-label={`${dentro ? 'Fechar' : 'Abrir'} ${h} de ${rotuloDia(dia)}`}
                  data-dia={dia} data-min={m}
                  onPointerDown={e => {if (e.pointerType !== 'mouse' || e.button === 0) comecar(dia, m, e.pointerType !== 'mouse', e.currentTarget);}}
                  onPointerEnter={() => entrar(dia, m)}
                  /* `onClick`, e não só `onPointerUp`: no WebKit do iPhone o
                     `pointerup` do toque não chegava a este botão e o toque
                     simplesmente não marcava nada — 121 toques sem uma
                     gravação no teste de 24/11. O clique sintético o
                     navegador entrega sempre, em mouse e em dedo. */
                  onPointerUp={e => {if (e.pointerType === 'mouse') soltarNoBloco(dia, m, e.currentTarget);}}
                  onClick={e => {if (!arrastando.current && !arrastoRef.current) soltarNoBloco(dia, m, e.currentTarget);}}
                  onPointerLeave={() => {if (pressLongo.current) {clearTimeout(pressLongo.current); pressLongo.current = null;}}}>{rotulo}</button>;
              }

              /* Para quem MARCA call, o fundo é só fundo: a faixa mostra
                 onde há disponibilidade, e quem recebe o clique são as
                 pílulas de horário desenhadas por cima (uma por call que
                 cabe). Antes cada meia hora era um botão, e a faixa inteira
                 virava um blocão sem dizer onde clicar nem que horário
                 sairia dali. */
              const passou = Date.parse(inicioISO) <= agora;
              return <div key={h} className={`${classe}${passou ? ' passou' : ''}`} aria-hidden="true">
                {ocupado && !callsDoDia.length ? <span className="cal-ocupado">Ocupado</span> : null}
              </div>;
            })}

            {/* AS PÍLULAS: um horário marcável por call que cabe na faixa. */}
            {!editando && slotsDoDia(dia).map(slot => <button key={slot.minuto} type="button"
              className="cal-slot" style={{top: `${topo(slot.minuto)}px`, height: `${(DURACAO / PASSO) * ALTURA - 4}px`}}
              data-hora={slot.hora}
              aria-label={`Marcar call ${rotuloDia(dia)} ${slot.hora}`}
              onClick={e => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                aoEscolherHorario({
                  closerId: slot.memberId, start: slot.inicioISO,
                  caixa: {left: r.left, top: r.top, width: r.width, height: r.height},
                });
              }}>
              {/* A palavra ESCRITA, e não só no hover: no celular não existe
                  hover, e o botão com a hora solta não dizia que era clicável. */}
              <span>{slot.hora}</span><em>Marcar</em>
            </button>)}

            {/* as calls por cima */}
            {callsDoDia.map(c => {
              const m = Number(new Date(Date.parse(c.start) - 3 * 3_600_000).toISOString().slice(11, 13)) * 60
                + Number(new Date(Date.parse(c.start) - 3 * 3_600_000).toISOString().slice(14, 16));
              return <button key={c.id} type="button"
                className={`cal-call etapa-${COR_ETAPA[c.etapa] ?? 'agendada'} cor-${corDoCloser(c.closerId)}`}
                style={{top: `${topo(m)}px`, height: `${Math.max(ALTURA - 3, (c.duration / PASSO) * ALTURA - 3)}px`}}
                onPointerDown={e => e.stopPropagation()}
                onClick={() => onAbrirLead(c.dealId)}>
                <b>{c.titulo}</b>
                <small>{paraHora(m)}{dados.souDono && dados.closers.length > 1 ? ` · ${dados.closers.find(x => x.id === c.closerId)?.nome.split(' ')[0] ?? ''}` : ''}</small>
              </button>;
            })}

            {ehHoje && minutosAgora >= inicioGrade && minutosAgora <= inicioGrade + linhas * PASSO &&
              <span className="cal-agora" style={{top: `${topo(minutosAgora)}px`}} aria-label="Agora" />}
          </div>
        </div>;
      })}
    </div>
  </div>;
}

// ---------------------------------------------------------------------------
function GradeMes({dias, dados, foco, onDia, corDoCloser}: {
  dias: string[]; dados: Dados | null; foco: string; onDia: (d: string) => void; corDoCloser: (id: string) => number;
}) {
  if (!dados) return null;
  const mes = foco.slice(0, 7);
  return <div className="cal-mes">
    {DIAS_CURTOS.map(x => <span key={x} className="cal-mes-cabeca">{x}</span>)}
    {dias.map(dia => {
      const doDia = dados.calls.filter(c => diaBrDoISO(c.start) === dia);
      return <button key={dia} className={`cal-mes-dia${dia.slice(0, 7) !== mes ? ' fora' : ''}${dia === dados.hoje ? ' hoje' : ''}`}
        onClick={() => onDia(dia)}>
        <span>{Number(dia.slice(8))}</span>
        <div className="cal-mes-calls">
          {doDia.slice(0, 3).map(c => <em key={c.id} className={`etapa-${COR_ETAPA[c.etapa] ?? 'agendada'} cor-${corDoCloser(c.closerId)}`}>{c.titulo}</em>)}
          {doDia.length > 3 && <em className="mais">mais {doDia.length - 3}</em>}
        </div>
      </button>;
    })}
  </div>;
}
