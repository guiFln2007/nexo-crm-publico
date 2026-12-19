'use client';

// O estado do e-mail, dito de um jeito que dá para agir.
//
// "A chave do Resend está no cofre" não responde à pergunta que a equipe faz,
// que é "o convite que eu mandei chegou?". Chave presente com domínio não
// verificado devolve 403 em todo envio, e a tela antiga mostrava isso como
// "ok".
//
// Aqui o que aparece é a fila: quantos saíram, quantos estão esperando, qual
// foi o último erro do Resend — e um botão que manda um e-mail de teste para
// quem está olhando a tela, que é a única prova que vale.

import {useCallback, useEffect, useState} from 'react';
import {AlertTriangle, Check, LoaderCircle, Mail, RefreshCw, Send} from 'lucide-react';

type Estado = {
  temChave: boolean;
  remetente: string;
  responderPara: string;
  dominio: string;
  enviados: number;
  pendentes: number;
  desistidos: number;
  ultimoErro: string | null;
  ultimoEnvio: string | null;
  recentes: {tipo: string; para: string; assunto: string; estado: string; erro: string | null; quando: string}[];
};

const quandoTexto = (iso: string | null) => {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 48 * 60) return `há ${Math.round(min / 60)} h`;
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
};

/** Mostra só o começo do endereço: a tela fica num monitor de escritório. */
const meioOculto = (email: string) => {
  const [nome, dominio] = email.split('@');
  if (!dominio) return email;
  return `${nome.slice(0, 3)}${nome.length > 3 ? '…' : ''}@${dominio}`;
};

export function PainelDeEmail() {
  const [d, setD] = useState<Estado | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState('');

  const buscar = useCallback(async () => {
    try {
      const r = await fetch('/api/email', {cache: 'no-store'});
      const j = await r.json() as Estado & {error?: string};
      if (!r.ok) throw new Error(j.error || 'Não foi possível ler o estado do e-mail.');
      setD(j); setErro('');
    } catch (e) {setErro((e as Error).message);}
  }, []);

  useEffect(() => {void buscar();}, [buscar]);

  const agir = async (acao: string) => {
    setOcupado(acao); setAviso(''); setErro('');
    try {
      const r = await fetch('/api/email', {
        method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'},
        body: JSON.stringify({acao}),
      });
      const j = await r.json() as {ok?: boolean; para?: string; error?: string; aviso?: string; enviadas?: number; tentadas?: number};
      if (!r.ok || !j.ok) throw new Error(j.error || 'Não deu certo.');
      setAviso(j.aviso ?? (acao === 'teste'
        ? `E-mail de teste enviado para ${j.para}. Se não chegar em um minuto, olhe o spam.`
        : `${j.enviadas ?? 0} de ${j.tentadas ?? 0} saíram agora.`));
      await buscar();
    } catch (e) {setErro((e as Error).message);}
    finally {setOcupado('');}
  };

  if (erro && !d) return <div className="form-error">{erro}</div>;
  if (!d) return <div className="empty"><LoaderCircle className="spin" size={18} /><p>Lendo a fila de e-mail…</p></div>;

  const travado = !d.temChave;
  const semDominio = d.dominio === 'resend.dev';

  return <div className="email-painel">
    <div className="email-estado">
      <span className={`badge ${travado ? 'gray' : d.desistidos ? 'red' : d.pendentes ? 'orange' : 'green'}`}>
        {travado ? <AlertTriangle size={11} /> : d.desistidos ? <AlertTriangle size={11} /> : <Check size={11} />}
        {travado ? 'Sem chave' : d.desistidos ? 'Com falha' : d.pendentes ? 'Fila andando' : 'Entregando'}
      </span>
      <dl>
        <div><dt>Remetente</dt><dd>{d.remetente}</dd></div>
        {!!d.responderPara && <div><dt>Resposta vai para</dt><dd>{d.responderPara}</dd></div>}
        <div><dt>Enviados</dt><dd>{d.enviados}</dd></div>
        <div><dt>Na fila</dt><dd>{d.pendentes}</dd></div>
        <div><dt>Desistiram</dt><dd>{d.desistidos}</dd></div>
        <div><dt>Último envio</dt><dd>{quandoTexto(d.ultimoEnvio)}</dd></div>
      </dl>
    </div>

    {travado && <p className="note-box wide">
      Falta a <code>RESEND_API_KEY</code> nos segredos do worker. Enquanto ela não entra, convite,
      aviso de call e lembrete ficam guardados na fila — <b>nada se perde</b> — e saem sozinhos
      no primeiro minuto depois que a chave for cadastrada.
    </p>}

    {!travado && semDominio && <p className="note-box wide">
      O remetente ainda é o endereço de teste do Resend (<code>onboarding@resend.dev</code>), que
      só entrega para o dono da conta Resend. Para a equipe receber, o domínio precisa estar
      verificado e o <code>RESEND_FROM</code> apontando para ele.
    </p>}

    {d.ultimoErro && <p className="int-erro">Último erro do Resend: {d.ultimoErro}</p>}
    {aviso && <p className="email-aviso" role="status">{aviso}</p>}
    {erro && <p className="int-erro" role="alert">{erro}</p>}

    <div className="email-botoes">
      <button className="btn primary" disabled={!!ocupado || travado} onClick={() => void agir('teste')}>
        {ocupado === 'teste' ? <LoaderCircle className="spin" size={15} /> : <Send size={15} />}
        Enviar e-mail de teste para mim
      </button>
      {d.pendentes > 0 && <button className="btn" disabled={!!ocupado} onClick={() => void agir('drenar')}>
        {ocupado === 'drenar' ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
        Tentar a fila agora
      </button>}
      {d.desistidos > 0 && <button className="btn" disabled={!!ocupado} onClick={() => void agir('retomar')}>
        {ocupado === 'retomar' ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
        Reenviar os que desistiram
      </button>}
    </div>

    {!!d.recentes.length && <>
      <h5>Últimos e-mails</h5>
      <ul className="email-recentes">
        {d.recentes.map((m, i) => <li key={i}>
          <span className={`badge ${m.estado === 'enviado' ? 'green' : m.estado === 'desistiu' ? 'red' : 'orange'}`}>
            {m.estado === 'enviado' ? 'enviado' : m.estado === 'desistiu' ? 'desistiu' : 'na fila'}
          </span>
          <div>
            <b>{m.assunto}</b>
            <small><Mail size={11} />{meioOculto(m.para)} · {m.tipo} · {quandoTexto(m.quando)}</small>
            {m.erro && <em className="int-erro">{m.erro}</em>}
          </div>
        </li>)}
      </ul>
    </>}
  </div>;
}
