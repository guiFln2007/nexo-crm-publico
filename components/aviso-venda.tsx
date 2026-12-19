'use client';

// Aviso de venda nova: card no canto, som, e a ponte para o aviso no celular.
//
// Três coisas moram aqui porque são a mesma história contada em lugares
// diferentes: o CRM aberto mostra o card e toca o som; o celular com o app
// instalado recebe push; e o service worker que faz o push funcionar é o mesmo
// que deixa o CRM instalável.
//
// O que decide "venda nova" é o `paid_at` da última venda que esta aba já viu,
// guardado no navegador. Sem isso, recarregar a página às 15h faria o CRM
// anunciar de novo as vendas da manhã.

import {useCallback, useEffect, useRef, useState} from 'react';
import {BadgeDollarSign, BellRing, Share, X} from 'lucide-react';

const MARCA = 'nexo-ultima-venda-vista';
const INTERVALO = 30_000;

type Venda = {
  orderId: string; plataforma: string; produto: string; operacao: string;
  comprador: string; pagaEm: string;
  brutoCents: number | null; moedaOriginal: string | null; brutoOriginalCents: number | null;
  /* A parte de quem está olhando, escrita no servidor. `null` quando a pessoa
     não participou da venda, ou quando a venda é anterior à comissão no aviso.
     O cliente NÃO calcula comissão: ele recebe o texto pronto, e por isso não
     existe caminho em que o navegador de alguém saiba a fatia de outro. */
  meuPapel: string | null; minhaComissaoCents: number | null;
  meuTitulo: string | null; meuTexto: string | null;
};

const money = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
const moneyIn = (centavos: number, moeda: string) => (centavos / 100).toLocaleString('pt-BR', {style: 'currency', currency: moeda});

const PLATAFORMA: Record<string, string> = {cakto: 'Cakto', tmb: 'TMB', zuptos: 'Zuptos'};

/** O valor do jeito que a venda aconteceu: dólar mostra o dólar e o real ao lado. */
function valorDaVenda(v: Venda): string | null {
  if (v.brutoCents === null) return null;
  if (v.moedaOriginal && v.brutoOriginalCents !== null) {
    return `${moneyIn(v.brutoOriginalCents, v.moedaOriginal)} ≈ ${money(v.brutoCents)}`;
  }
  return money(v.brutoCents);
}

export function useAvisoDeVenda(ativo: boolean, tocar: () => void) {
  const [fila, setFila] = useState<Venda[]>([]);
  const ultima = useRef<string>('');
  const primeiraRodada = useRef(true);
  // `tocar` vem do hook de som e é uma função nova a cada render. Usada como
  // dependência direta, ela recriaria o `setInterval` em todo render — e um
  // intervalo que é sempre recriado nunca chega aos 30 segundos, então o aviso
  // simplesmente não apareceria.
  const tocarRef = useRef(tocar);
  tocarRef.current = tocar;

  const buscar = useCallback(async () => {
    try {
      const desde = ultima.current || new Date().toISOString();
      const r = await fetch(`/api/vendas/recentes?desde=${encodeURIComponent(desde)}`, {credentials: 'same-origin'});
      if (!r.ok) return;
      const j = await r.json() as {agora: string; vendas: Venda[]};
      const novas = j.vendas.filter(v => v.pagaEm > (ultima.current || ''));
      if (novas.length) ultima.current = novas[0].pagaEm;
      else if (!ultima.current) ultima.current = j.agora;
      try { localStorage.setItem(MARCA, ultima.current); } catch { /* aba privada */ }

      // A primeira rodada só estabelece o marco. Sem isso, abrir o CRM depois
      // do almoço despejaria na tela toda venda da manhã de uma vez.
      if (primeiraRodada.current) { primeiraRodada.current = false; return; }
      if (!novas.length) return;

      setFila(atual => [...novas.filter(n => !atual.some(a => a.orderId === n.orderId)), ...atual].slice(0, 4));
      tocarRef.current();
    } catch { /* rede cai, a próxima rodada pega */ }
  }, []);

  useEffect(() => {
    if (!ativo) return;
    try {
      const guardada = localStorage.getItem(MARCA);
      // Marca de mais de um dia não serve de ponto de partida: a janela do
      // endpoint é de 24h, e o aviso é sobre agora.
      if (guardada && Date.now() - Date.parse(guardada) < 86_400_000) {
        ultima.current = guardada;
        primeiraRodada.current = false;
      }
    } catch { /* aba privada */ }

    void buscar();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void buscar(); }, INTERVALO);
    const aoVoltar = () => { if (document.visibilityState === 'visible') void buscar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('online', aoVoltar);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', aoVoltar); window.removeEventListener('online', aoVoltar); };
  }, [ativo, buscar]);

  return {fila, fechar: (orderId: string) => setFila(f => f.filter(v => v.orderId !== orderId))};
}

export function AvisosDeVenda({fila, fechar, onAbrir}: {fila: Venda[]; fechar: (id: string) => void; onAbrir?: () => void}) {
  if (!fila.length) return null;
  return <div className="venda-avisos" role="status" aria-live="polite">
    {fila.map(v => {
      const valor = valorDaVenda(v);
      /* O título e a linha de baixo vêm do servidor quando esta pessoa tem
         fatia na venda — o MESMO texto que chega no celular dela. Sem fatia,
         o card continua sendo o aviso de sempre. */
      return <article className={`venda-aviso${v.minhaComissaoCents !== null ? ' com-comissao' : ''}`} key={v.orderId}>
        <span className="venda-aviso-icone"><BadgeDollarSign size={19} /></span>
        <div>
          <strong>{v.meuTitulo || `Venda nova${valor ? ` · ${valor}` : ''}`}</strong>
          <p>{v.meuTexto || v.produto || 'Produto sem nome'}</p>
          <small>{[v.comprador, PLATAFORMA[v.plataforma] ?? v.plataforma, v.operacao.replace(/_/g, ' ')].filter(Boolean).join(' · ')}</small>
        </div>
        <button className="icon-btn" aria-label="Fechar aviso" onClick={() => { fechar(v.orderId); onAbrir?.(); }}><X size={15} /></button>
      </article>;
    })}
  </div>;
}

// ---------------------------------------------------------------------------
// Aviso no celular
// ---------------------------------------------------------------------------
type EstadoPush = 'indisponivel' | 'nao-configurado' | 'desligado' | 'ligado' | 'recusado' | 'pedindo';

/**
 * Registra o service worker e cuida da assinatura do aviso no aparelho.
 *
 * O service worker é registrado sempre que o navegador aceita, mesmo sem
 * ninguém pedir push: é ele que faz o CRM aparecer como instalável, e
 * instalar no iPhone é pré-requisito para notificação funcionar lá.
 */
export function usePushDoAparelho(autenticado = true) {
  const [estado, setEstado] = useState<EstadoPush>('indisponivel');
  const [erro, setErro] = useState('');
  const chave = useRef<string>('');

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    let vivo = true;
    void (async () => {
      try {
        // O service worker é registrado mesmo sem login: é ele que faz o CRM
        // aparecer como instalável, e a pessoa pode querer instalar antes de
        // entrar. Só a parte que fala com a API espera a sessão — senão a tela
        // de login faz um 401 por carregamento, sem nenhum ganho.
        const reg = await navigator.serviceWorker.register('/sw.js', {scope: '/'});
        if (!vivo || !autenticado) return;
        if (!('PushManager' in window) || !('Notification' in window)) { setEstado('indisponivel'); return; }

        const r = await fetch('/api/push', {credentials: 'same-origin'});
        const j = await r.json() as {configurado: boolean; chave?: string};
        if (!vivo) return;
        if (!j.configurado || !j.chave) { setEstado('nao-configurado'); return; }
        chave.current = j.chave;

        const assinatura = await reg.pushManager.getSubscription();
        if (!vivo) return;
        if (assinatura) setEstado('ligado');
        else setEstado(Notification.permission === 'denied' ? 'recusado' : 'desligado');
      } catch (e) {
        if (vivo) { setEstado('indisponivel'); setErro(e instanceof Error ? e.message : ''); }
      }
    })();
    return () => { vivo = false; };
  }, [autenticado]);

  const ligar = useCallback(async () => {
    setErro(''); setEstado('pedindo');
    try {
      const permissao = await Notification.requestPermission();
      if (permissao !== 'granted') { setEstado(permissao === 'denied' ? 'recusado' : 'desligado'); return; }

      const reg = await navigator.serviceWorker.ready;
      // `userVisibleOnly` é obrigatório no Chrome: push silencioso é recusado.
      const assinatura = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: chave.current,
      });
      const r = await fetch('/api/push', {
        method: 'POST', credentials: 'same-origin',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({assinatura: assinatura.toJSON(), testar: true}),
      });
      if (!r.ok) throw new Error((await r.json() as {error?: string}).error || 'não foi possível guardar a assinatura');
      setEstado('ligado');
    } catch (e) {
      setEstado('desligado');
      setErro(e instanceof Error ? e.message : 'falha ao ligar o aviso');
    }
  }, []);

  const desligar = useCallback(async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const assinatura = await reg.pushManager.getSubscription();
      if (assinatura) {
        await fetch('/api/push', {
          method: 'DELETE', credentials: 'same-origin',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({endpoint: assinatura.endpoint}),
        });
        await assinatura.unsubscribe();
      }
      setEstado('desligado');
    } catch (e) { setErro(e instanceof Error ? e.message : 'falha ao desligar'); }
  }, []);

  return {estado, erro, ligar, desligar};
}

// ---------------------------------------------------------------------------
// O convite para ligar o aviso neste celular
// ---------------------------------------------------------------------------
/*
 * Por que isto existe: em 30/11 as chaves VAPID estavam no cofre, o envio
 * funcionava, o teste passava — e `push_subscriptions` tinha ZERO linhas.
 * Nenhum aparelho da equipe tinha assinado. Não era bug: o interruptor morava
 * em Aparência e sons, cinco toques abaixo, e ninguém abre Aparência.
 *
 * Então o convite vai onde a pessoa já está, no topo da primeira tela, e some
 * sozinho. Duas regras que ele respeita:
 *
 * - **só no celular**, porque aviso no aparelho é sobre o CRM fechado. No
 *   desktop o card no canto já resolve, e o interruptor de Aparência continua
 *   lá para quem quiser;
 * - **some para sempre depois de duas dispensas.** Um aviso que volta toda vez
 *   vira parte do cenário e deixa de ser lido — e some junto a chance de a
 *   pessoa ligar no dia em que decidir ligar.
 */
const DISPENSAS = 'nexo-convite-push-nao';
const LIMITE_DE_DISPENSAS = 2;

const ehCelular = () =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;

/** iPhone ou iPad: lá o push SÓ existe depois de instalar na tela de início. */
const ehIOS = () =>
  typeof navigator !== 'undefined'
  && (/iphone|ipad|ipod/i.test(navigator.userAgent)
    // iPad com iPadOS se apresenta como Mac; o toque é o que o entrega.
    || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/** O CRM aberto como app, e não dentro do Safari. */
const instalado = () =>
  typeof window !== 'undefined'
  && (window.matchMedia('(display-mode: standalone)').matches
    || (navigator as unknown as {standalone?: boolean}).standalone === true);

export function ConviteDeAviso({push}: {push: ReturnType<typeof usePushDoAparelho>}) {
  const {estado, erro, ligar} = push;
  const [dispensas, setDispensas] = useState<number | null>(null);
  const [celular, setCelular] = useState(false);
  const [iosNoSafari, setIosNoSafari] = useState(false);

  useEffect(() => {
    setCelular(ehCelular());
    setIosNoSafari(ehIOS() && !instalado());
    try { setDispensas(Number(localStorage.getItem(DISPENSAS) ?? 0) || 0); }
    catch { setDispensas(0); }
  }, []);

  const dispensar = () => {
    const n = (dispensas ?? 0) + 1;
    setDispensas(n);
    try { localStorage.setItem(DISPENSAS, String(n)); } catch { /* aba privada */ }
  };

  // `dispensas === null` é o primeiro render, antes de ler o navegador: não
  // mostra nada, para o card não piscar e sumir em quem já dispensou.
  if (dispensas === null || !celular || dispensas >= LIMITE_DE_DISPENSAS) return null;
  // Já ligado, ou servidor sem chave: não há o que convidar.
  if (estado === 'ligado' || estado === 'nao-configurado') return null;
  // Recusado no navegador não se resolve por botão: quem resolve é a pessoa,
  // nas permissões do site. O card de Aparência explica isso.
  if (estado === 'recusado') return null;
  // iPhone dentro do Safari não tem push: o convite ali é para INSTALAR.
  if (estado === 'indisponivel' && !iosNoSafari) return null;

  return <aside className="convite-push" role="note">
    <span className="convite-push-icone"><BellRing size={20} /></span>
    <div>
      <strong>Ative os avisos de venda e de call neste celular</strong>
      {iosNoSafari
        ? <p>
          No iPhone o aviso só funciona com o AXO instalado. Toque em
          {' '}<Share size={13} aria-hidden />{' '}<b>Compartilhar</b>, depois em
          {' '}<b>Adicionar à Tela de Início</b>, e abra o AXO por lá.
        </p>
        : <p>Venda que entra e call que começa chegam aqui, com o CRM fechado.{erro ? ` (${erro})` : ''}</p>}
    </div>
    {/* No iPhone dentro do Safari não há o que ativar: a ação é instalar, e o
        passo a passo está no texto. A caixa de ações sabe disso para o "Agora
        não" não ficar sozinho no meio de um vão. */}
    <div className="convite-push-acoes" data-so-dispensar={iosNoSafari ? '1' : undefined}>
      {!iosNoSafari && <button className="btn primary" disabled={estado === 'pedindo'} onClick={() => void ligar()}>
        {estado === 'pedindo' ? 'Pedindo…' : 'Ativar'}
      </button>}
      <button className="text-btn" onClick={dispensar}>Agora não</button>
    </div>
    <button className="icon-btn convite-push-x" aria-label="Dispensar" onClick={dispensar}><X size={16} /></button>
  </aside>;
}

/* A TELA DE ATIVAÇÃO — o primeiro login pelo celular.
 *
 * A faixa acima (`ConviteDeAviso`) é para quem já usa o CRM e um dia resolve
 * ligar. Esta tela é para o PRIMEIRO acesso pelo celular, e existe porque
 * `push_subscriptions` passou de 19/11 a 30/11 com ZERO linhas: o interruptor
 * morava em Aparência e sons, ninguém abre Aparência, e a faixa é fácil de
 * dispensar sem ler. Aqui a pessoa chega num lugar onde a única coisa a fazer
 * é tocar UM botão e responder "Permitir".
 *
 * Aparece uma vez por aparelho. Tocar em Ativar ou em Depois fecha para
 * sempre — a faixa continua existindo para quem escolheu Depois, e o
 * interruptor de Aparência para quem mudar de ideia.
 *
 * No iPhone fora do app instalado NÃO há botão: lá o push não existe antes de
 * Adicionar à Tela de Início, e oferecer "Ativar" seria oferecer uma coisa que
 * falha. A tela ensina a instalar e se despede.
 */
const ATIVACAO_VISTA = 'nexo-ativacao-vista';

export function TelaDeAtivacao({push}: {push: ReturnType<typeof usePushDoAparelho>}) {
  const {estado, erro, ligar} = push;
  const [mostrar, setMostrar] = useState<boolean | null>(null);
  const [iosNoSafari, setIosNoSafari] = useState(false);

  useEffect(() => {
    const celular = ehCelular();
    setIosNoSafari(ehIOS() && !instalado());
    let vista = true;
    try { vista = !!localStorage.getItem(ATIVACAO_VISTA); } catch { vista = true; }
    setMostrar(celular && !vista);
  }, []);

  const fechar = () => {
    setMostrar(false);
    try { localStorage.setItem(ATIVACAO_VISTA, new Date().toISOString()); } catch { /* aba privada */ }
  };

  /* Ligou: a tela se despede sozinha. O teste de verdade é o aviso que chega
     no mesmo instante — `/api/push` manda um ao assinar. */
  useEffect(() => { if (mostrar && estado === 'ligado') fechar(); }, [mostrar, estado]);

  if (mostrar === null || !mostrar) return null;
  // Servidor sem chave, ou navegador que já recusou: não há o que ativar aqui.
  if (estado === 'nao-configurado' || estado === 'recusado' || estado === 'ligado') return null;
  if (estado === 'indisponivel' && !iosNoSafari) return null;

  return <div className="ativacao" role="dialog" aria-modal="true" aria-label="Ativar avisos">
    <div className="ativacao-corpo">
      <span className="ativacao-icone"><BellRing size={34} /></span>
      {iosNoSafari ? <>
        <h2>Instale o AXO neste iPhone</h2>
        <p>
          No iPhone o aviso de venda e de call só funciona com o AXO instalado.
          São dois toques: <Share size={15} aria-hidden /> <b>Compartilhar</b>,
          depois <b>Adicionar à Tela de Início</b>. Abra o AXO por lá e o
          convite para ativar aparece.
        </p>
        <button className="btn primary ativacao-botao" onClick={fechar}>Entendi</button>
      </> : <>
        <h2>Ative os avisos neste celular</h2>
        <p>
          Venda que entra e call que começa chegam aqui, com o CRM fechado.
          Um toque e o iPhone pergunta se pode avisar: responda <b>Permitir</b>.
          {erro ? ` (${erro})` : ''}
        </p>
        <button className="btn primary ativacao-botao" disabled={estado === 'pedindo'} onClick={() => void ligar()}>
          {estado === 'pedindo' ? 'Esperando o Permitir…' : 'Ativar avisos'}
        </button>
        <button className="text-btn ativacao-depois" onClick={fechar}>Depois</button>
      </>}
    </div>
  </div>;
}

const RECADO: Record<EstadoPush, string> = {
  indisponivel: 'Este navegador não recebe aviso no aparelho. No iPhone, só funciona depois de instalar o AXO na tela de início.',
  'nao-configurado': 'O servidor ainda não tem a chave de aviso. Rode scripts/chaves-push.mjs e suba os segredos.',
  desligado: 'Receba o aviso de venda no celular, com o CRM fechado.',
  ligado: 'Este aparelho recebe aviso de venda.',
  recusado: 'O navegador bloqueou os avisos. Libere a notificação do AXO nas permissões do site e volte aqui.',
  pedindo: 'Esperando a resposta do navegador…',
};

export function PushSettings({push}: {push: ReturnType<typeof usePushDoAparelho>}) {
  const {estado, erro, ligar, desligar} = push;
  const podeLigar = estado === 'desligado';
  return <div className="preference-row">
    <div><b>Aviso de venda neste aparelho</b><p>{RECADO[estado]}{erro ? ` (${erro})` : ''}</p></div>
    {estado === 'ligado'
      ? <button className="btn" onClick={() => void desligar()}>Desligar</button>
      : <button className="btn" disabled={!podeLigar} onClick={() => void ligar()}><BellRing size={14} />{estado === 'pedindo' ? 'Pedindo…' : 'Ligar aviso'}</button>}
  </div>;
}
