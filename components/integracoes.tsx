'use client';

// A tela Integrações: um cartão por app, todos do mesmo tamanho.
//
// Era uma pilha de blocos de alturas diferentes — o painel de fontes em cima,
// um bloco gigante do Instagram no meio e, embaixo, cartões de canal que
// estouravam a coluna (TMB e WhatsApp saíam pela direita). O relay aparecia
// com o JSON cru da última rodada.
//
// Agora é uma grade: cada app tem logo, nome, selo de status e a última
// atividade em texto de gente. O detalhe — o que falta, o endereço do webhook,
// os passos — vive no modal de "Configurar", que é onde alguém vai quando quer
// mexer, e não o tempo todo na frente de quem só queria conferir.

import {useEffect, useState} from 'react';
import type {ReactNode} from 'react';
import {AlertTriangle, CheckCircle2, CircleSlash, ExternalLink, LoaderCircle, RefreshCw, Settings2, XCircle} from 'lucide-react';
import {PainelDeEmail} from './painel-email';
import {Modal} from './modal';

type Fonte = {
  id: string; nome: string; tipo: 'api' | 'webhook';
  configurada: boolean; status: 'ok' | 'erro' | 'sem_sinal' | 'nao_configurada';
  ultimoEvento: string | null; ultimoErro: string | null; erroEm: string | null;
  eventos24h: number; recusados24h: number; detalhe: string;
};
type Dados = {
  fontes: Fonte[];
  relay: {configurado: boolean; url: string | null; fila: {total: number; porPlataforma: Record<string, number>; maisAntigo: string | null} | null};
  vendas: {platform: string; ultima: string | null; visto_em: string | null; total: number}[];
  publico: {webhookBase: string | null};
  alertas: string[];
};

/** Logo oficial, do simple-icons. App sem logo publicado cai nas iniciais. */
const LOGO_INSTAGRAM = 'M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077';
const LOGO_WHATSAPP = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z';
const LOGO_VERCEL = 'M24 22.525H0l12-21.05 12 21.05z';
const LOGO_RESEND = 'M2.023 0v24h5.553v-8.434h2.998L15.326 24h6.65l-5.372-9.258a7.652 7.652 0 0 0 3.316-3.016c.709-1.21 1.062-2.57 1.062-4.08 0-1.462-.353-2.767-1.062-3.91-.709-1.165-1.692-2.079-2.95-2.742C15.737.331 14.355 0 12.823 0Zm5.553 4.87h4.219c.731 0 1.349.125 1.851.376.526.252.925.618 1.2 1.098.274.457.412.994.412 1.611S15.132 9.12 14.88 9.6c-.229.48-.572.856-1.03 1.13-.434.252-.948.38-1.542.38H7.576Z';

type App = {
  id: string; nome: string; cor: string; logo?: string; iniciais?: string;
  fontes: string[]; oque: string; passos: string[]; site?: string;
};

/* Um app por cartão. `fontes` são os ids que a API devolve e que falam desse
   app: a Cakto tem API e webhook, e o selo do cartão é o pior dos dois. */
const APPS: App[] = [
  {
    id: 'cakto', nome: 'Cakto', cor: '#00c16a', iniciais: 'CK',
    fontes: ['cakto-api', 'cakto-webhook'], site: 'https://app.cakto.com.br',
    oque: 'Checkout do low ticket. Traz venda, estorno e comprador, por webhook e por varredura da API.',
    passos: [
      'No painel da Cakto, em Integrações, aponte o webhook para o endereço abaixo.',
      'Marque os eventos de venda aprovada, reembolso, chargeback e cancelamento.',
      'As chaves do aplicativo ficam no cofre do servidor, nunca nesta tela.',
    ],
  },
  {
    id: 'tmb', nome: 'TMB', cor: '#ff5a36', iniciais: 'TMB',
    fontes: ['tmb-api', 'tmb-webhook'], site: 'https://app.tmbeducacao.com.br',
    oque: 'Checkout da mentoria. O CRM sonda a API a cada minuto e também aceita webhook.',
    passos: [
      'No painel da TMB, cadastre o webhook no endereço abaixo.',
      'Cabeçalho x-nexo-tmb-token, com o token que está no cofre.',
      'Eventos: venda efetivada, estorno e cancelamento.',
    ],
  },
  {
    id: 'zuptos', nome: 'Zuptos', cor: '#7a5cff', iniciais: 'ZP',
    fontes: ['zuptos-webhook'],
    oque: 'Checkout alternativo. Entra por webhook quando alguma oferta estiver lá.',
    passos: ['Cadastre o webhook no endereço abaixo.', 'O token fica no cofre do servidor.'],
  },
  {
    id: 'instagram', nome: 'Instagram', cor: '#e1306c', logo: LOGO_INSTAGRAM,
    fontes: ['instagram'], site: 'https://developers.facebook.com',
    oque: 'Direct do @adsborba. A DM entra na caixa Conversas; virar lead continua sendo decisão de quem atende.',
    passos: [
      'No app da Meta, assine o webhook de mensagens da conta.',
      'Na conta do Instagram, ligue "Permitir acesso a mensagens" — sem isso dá para receber, mas não para responder.',
      'O token da conta fica no cofre do relay.',
    ],
  },
  {
    id: 'whatsapp', nome: 'WhatsApp', cor: '#25d366', logo: LOGO_WHATSAPP,
    fontes: ['whatsapp'], site: 'https://business.facebook.com',
    oque: 'Mensagem pela WhatsApp Business Platform. Hoje nada entra nem sai por aqui.',
    passos: [
      'Conta na WhatsApp Business Platform, com número habilitado.',
      'Chave do app e conta do número cadastrados no cofre.',
      'Assinar o webhook de mensagens do número.',
    ],
  },
  {
    id: 'resend', nome: 'Resend', cor: '#9aa4b2', logo: LOGO_RESEND,
    fontes: ['resend'], site: 'https://resend.com/domains',
    oque: 'E-mail do CRM: convite de acesso e aviso de call marcada para o closer.',
    passos: [
      'Verificar o domínio no Resend e publicar os registros de DNS que ele pedir.',
      'Colar a chave no cofre do servidor — nunca no chat.',
      'Sem a chave o CRM não quebra: a call é marcada e o e-mail fica como pendente.',
    ],
  },
  {
    id: 'relay', nome: 'Relay Vercel', cor: '#cfd6e4', logo: LOGO_VERCEL,
    fontes: ['relay'],
    oque: 'A caixa postal das plataformas. Guarda a entrega até o CRM confirmar que processou.',
    passos: [
      'O CRM puxa a fila a cada minuto.',
      'Entrega não confirmada fica guardada por 30 dias e volta na rodada seguinte.',
      'Endereço e token do relay ficam no cofre.',
    ],
  },
];

const SELO: Record<Fonte['status'], {texto: string; cor: string; Icone: typeof CheckCircle2}> = {
  ok: {texto: 'Conectado', cor: 'green', Icone: CheckCircle2},
  erro: {texto: 'Com erro', cor: 'red', Icone: XCircle},
  sem_sinal: {texto: 'Sem sinal', cor: 'orange', Icone: AlertTriangle},
  nao_configurada: {texto: 'Não configurado', cor: 'gray', Icone: CircleSlash},
};
/** O selo do app é o pior estado entre as fontes dele. */
const ORDEM: Fonte['status'][] = ['erro', 'nao_configurada', 'sem_sinal', 'ok'];

const faz = (v: string | null) => {
  if (!v) return 'sem evento ainda';
  const min = Math.floor((Date.now() - new Date(v).getTime()) / 60_000);
  if (min < 1) return 'agora mesmo';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} dias`;
};
const quando = (v: string | null) =>
  v ? new Date(v).toLocaleString('pt-BR', {day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'}) : '—';

function Logo({app}: {app: App}) {
  return <span className="int-logo" style={{color: app.cor, background: `${app.cor}1f`}}>
    {app.logo
      ? <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d={app.logo} /></svg>
      : <b>{app.iniciais}</b>}
  </span>;
}

export default function Integracoes({extraInstagram}: {extraInstagram?: ReactNode}) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [recarregando, setRecarregando] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  /* O contador é o que dispara a busca de novo. `recarregando` fora das
     dependências de propósito: ele muda DENTRO do efeito, e como dependência
     viraria um laço de requisições. */
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      try {
        const r = await fetch('/api/fontes', {cache: 'no-store'});
        const j = await r.json() as Dados & {error?: string};
        if (!r.ok) throw new Error(j.error || 'Não foi possível carregar.');
        if (vivo) {setD(j); setErro('');}
      } catch (e) {if (vivo) setErro((e as Error).message);}
      finally {if (vivo) setRecarregando(false);}
    };
    void carregar();
    const t = setInterval(() => {if (document.visibilityState === 'visible') void carregar();}, 60_000);
    return () => {vivo = false; clearInterval(t);};
  }, [rodada]);

  if (erro) return <div className="form-error">{erro}</div>;
  if (!d) return <div className="empty"><LoaderCircle className="spin" size={20} /><p>Carregando integrações…</p></div>;

  const fontesDe = (app: App) => d.fontes.filter((f) => app.fontes.includes(f.id));
  const estadoDe = (app: App): Fonte['status'] => {
    const fs = fontesDe(app);
    if (!fs.length) return 'nao_configurada';
    return ORDEM.find((s) => fs.some((f) => f.status === s)) ?? 'ok';
  };
  const ultimoDe = (app: App) => fontesDe(app).map((f) => f.ultimoEvento).filter(Boolean).sort().at(-1) ?? null;
  const resumoDe = (app: App) => {
    const base = fontesDe(app)[0]?.detalhe ?? 'não aparece no painel de fontes';
    if (app.id === 'relay' && d.relay.fila) return `${base}${d.relay.fila.total ? ` · ${d.relay.fila.total} na fila` : ' · fila vazia'}`;
    return base;
  };

  const appAberto = APPS.find((a) => a.id === aberto);

  return <>
    <div className="int-topo">
      <div>
        <h3>Seus aplicativos</h3>
        <p>O selo diz o que acontece hoje, não o que está cadastrado.</p>
      </div>
      <button className="text-btn" onClick={() => {setRecarregando(true); setRodada(x => x + 1);}}>
        {recarregando ? <LoaderCircle className="spin" size={13} /> : <RefreshCw size={13} />} Atualizar
      </button>
    </div>

    {!!d.alertas.length && <div className="note-box wide">
      <AlertTriangle size={18} />
      <div><b>Sem sinal há mais de 24h</b><p>{d.alertas.join(', ')}. Confira se o endereço do webhook continua cadastrado na plataforma.</p></div>
    </div>}

    <div className="int-grade">
      {APPS.map((app) => {
        const s = SELO[estadoDe(app)];
        return <article className="panel int-card" key={app.id}>
          <div className="int-card-topo">
            <Logo app={app} />
            <span className={`badge ${s.cor}`}><s.Icone size={12} /> {s.texto}</span>
          </div>
          <h4>{app.nome}</h4>
          <p className="int-resumo">{resumoDe(app)}</p>
          <span className="int-quando">Último evento: {faz(ultimoDe(app))}</span>
          <button className="btn int-config" onClick={() => setAberto(app.id)}><Settings2 size={14} />Configurar</button>
        </article>;
      })}
    </div>

    <div className="panel int-vendas">
      <div className="panel-heading"><h3>Última venda por plataforma</h3></div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Plataforma</th><th>Venda mais recente</th><th>Última sincronização</th><th className="number">Vendas no CRM</th></tr></thead>
          <tbody>{d.vendas.map((v) => <tr key={v.platform}>
            <td>{v.platform}</td>
            <td>{quando(v.ultima)} <span className="tiny muted">{faz(v.ultima)}</span></td>
            <td>{quando(v.visto_em)}</td>
            <td className="number">{v.total}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>

    {appAberto && <Modal titulo={appAberto.nome} onFechar={() => setAberto(null)}
      rodape={<>
        {appAberto.site && <a className="btn" href={appAberto.site} target="_blank" rel="noreferrer">Abrir o painel<ExternalLink size={14} /></a>}
        <button className="btn primary" onClick={() => setAberto(null)}>Fechar</button>
      </>}>
      <div className="int-modal">
        <p className="int-oque">{appAberto.oque}</p>

        <h5>Como está agora</h5>
        <ul className="int-estado">
          {fontesDe(appAberto).map((f) => {
            const s = SELO[f.status];
            return <li key={f.id}>
              <span className={`badge ${s.cor}`}><s.Icone size={11} /> {s.texto}</span>
              <div>
                <b>{f.nome}</b>
                <small>{f.detalhe} · último evento {faz(f.ultimoEvento)}</small>
                {f.ultimoErro && <em className="int-erro">{f.ultimoErro}</em>}
              </div>
            </li>;
          })}
          {!fontesDe(appAberto).length && <li>
            <span className="badge gray">Não configurado</span>
            <div><b>Sem sinal nenhum</b><small>Este app ainda não aparece no painel de fontes.</small></div>
          </li>}
        </ul>

        <h5>O que fazer</h5>
        <ol className="int-passos">{appAberto.passos.map((p, i) => <li key={i}>{p}</li>)}</ol>

        {['cakto', 'tmb', 'zuptos'].includes(appAberto.id) && d.publico.webhookBase && <>
          <h5>Endereço do webhook</h5>
          <code className="int-url">{d.publico.webhookBase}/api/webhooks/{appAberto.id}</code>
        </>}

        {appAberto.id === 'instagram' && extraInstagram}
        {appAberto.id === 'resend' && <PainelDeEmail />}
      </div>
    </Modal>}
  </>;
}
