'use client';
import { useCallback, useEffect, useState } from 'react';
import Importar from './importar';
import { AlertTriangle, CalendarClock, Copy, Eye, KeyRound, LoaderCircle, Mail, MoreHorizontal, RefreshCw, ShieldOff, ShieldCheck, UserCog, Download } from 'lucide-react';
import { AvatarPessoa } from './perfil';
import { funcaoDe, type Member, type State } from '@/lib/crm';

const money = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const quando = (v: string | null) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) : '—');

type Membro = {
  id: string; email: string; name: string; role: 'admin' | 'member';
  active: number; last_login_at: string | null; tem_senha: number; sessoes: number; convite_expira: string | null;
};

/** Alguém da equipe do CRM que ainda não tem conta para entrar. */
type SemAcesso = { id: string; nome: string; papel: string; funcao: string; email: string; operacoes: string[] };

async function buscarMembros(): Promise<{ membros: Membro[]; semAcesso: SemAcesso[]; erro: string }> {
  try {
    const r = await fetch('/api/equipe', { cache: 'no-store' });
    const d = await r.json() as { membros?: Membro[]; semAcesso?: SemAcesso[]; error?: string };
    if (!r.ok) throw new Error(d.error || 'Não foi possível carregar a equipe.');
    return { membros: d.membros ?? [], semAcesso: d.semAcesso ?? [], erro: '' };
  } catch (e) { return { membros: [], semAcesso: [], erro: (e as Error).message }; }
}

/** Equipe: quem tem acesso ao CRM. Só o admin enxerga e mexe. */
const PAPEIS = ['SDR', 'Closer', 'Suporte/CS', 'Gestor', 'Editor', 'Administrador'] as const;

export function Acessos({ notify, operacoes, state, onVerComo, onEditar, onHorarios }: {
  notify: (t: string, erro?: boolean) => void;
  operacoes: string[];
  /** O documento do CRM: é dele que saem cargo, função e os números do mês. */
  state?: State | null;
  onVerComo?: (m: Member) => void;
  onEditar?: (m: Member) => void;
  onHorarios?: (m: Member) => void;
}) {
  const [novo, setNovo] = useState({ nome: '', email: '', papel: 'SDR' as string, operacoes: [] as string[], verValores: false, editarTodos: false });
  const [criando, setCriando] = useState(false);
  const [membros, setMembros] = useState<Membro[] | null>(null);
  const [semAcesso, setSemAcesso] = useState<SemAcesso[]>([]);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [envio, setEnvio] = useState<{remetente: string; temChave: boolean} | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [links, setLinks] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState('');

  /* A conta e a ficha são a mesma pessoa em dois lugares. Casa por id e, se
     não bater, por e-mail: conta criada pelo formulário nasce com id próprio. */
  const pessoaDoDocumento = (c: { id: string; email: string }) =>
    state?.members.find((m) => m.id === c.id)
    ?? state?.members.find((m) => (m.email || '').toLowerCase() === (c.email || '').toLowerCase());

  /* Calls e vendas DO MÊS, contadas no documento que a tela já tem.
     Call cancelada não conta (ela não aconteceu); venda conta pelo `wonAt`,
     que é derivado da venda ativa do lead — e não pelo `updatedAt`, que muda
     a cada anotação. */
  const mes = new Date().toISOString().slice(0, 7);
  const numerosDe = (memberId: string) => ({
    calls: (state?.meetings ?? []).filter((m) => m.ownerId === memberId && m.status !== 'Cancelada' && m.start.slice(0, 7) === mes).length,
    wins: (state?.deals ?? []).filter((d) => d.stage === 'won' && (d.closerId === memberId || d.ownerId === memberId) && (d.wonAt || d.updatedAt || '').slice(0, 7) === mes).length,
  });

  const carregar = useCallback(async () => {
    const m = await buscarMembros();
    if (m.erro) setErro(m.erro); else { setMembros(m.membros); setSemAcesso(m.semAcesso); }
  }, []);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const m = await buscarMembros();
      if (!vivo) return;
      if (m.erro) setErro(m.erro); else { setMembros(m.membros); setSemAcesso(m.semAcesso); }
      /* De onde o convite sai, dito ANTES de clicar: a pergunta que vem
         depois de "convidei e não chegou" é sempre essa. */
      try {
        const r = await fetch('/api/email', { cache: 'no-store' });
        if (r.ok && vivo) {
          const j = await r.json() as {remetente: string; temChave: boolean};
          setEnvio({ remetente: j.remetente, temChave: j.temChave });
        }
      } catch { /* a tela de acessos funciona sem isso */ }
    })();
    return () => { vivo = false; };
  }, []);

  /** Dá acesso a quem já está na equipe: conta com o MESMO cadastro, e convite. */
  async function liberar(p: SemAcesso) {
    const email = (emails[p.id] ?? p.email ?? '').trim();
    if (!email) { notify(`Escreva o e-mail de ${p.nome.split(' ')[0]} antes.`, true); return; }
    if (ocupado) return;
    setOcupado(p.id + 'liberar');
    try {
      const r = await fetch('/api/equipe', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'liberar-acesso', memberId: p.id, email }),
      });
      const d = await r.json() as { ok?: boolean; id?: string; enviado?: boolean; link?: string; motivo?: string; error?: string };
      if (!r.ok) throw new Error(d.error || 'Não deu certo.');
      if (d.enviado) notify(`Convite enviado para ${email}.`);
      else { setLinks((l) => ({ ...l, [p.id]: d.link || '' })); notify(`O e-mail não saiu (${d.motivo}). Copie o link e mande você mesmo.`, true); }
      await carregar();
    } catch (e) { notify((e as Error).message, true); }
    finally { setOcupado(''); }
  }

  async function agir(m: Membro, action: string) {
    if (ocupado) return;
    setOcupado(m.id + action);
    try {
      const r = await fetch('/api/equipe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, userId: m.id }),
      });
      const d = await r.json() as { error?: string; enviado?: boolean; link?: string; motivo?: string };
      if (!r.ok) throw new Error(d.error || 'Não deu certo.');
      if (action === 'convidar') {
        if (d.enviado) notify(`Convite enviado para ${m.email}.`);
        else { setLinks((l) => ({ ...l, [m.id]: d.link || '' })); notify(`Sem provedor de e-mail (${d.motivo}). Copie o link e mande você mesmo.`); }
      } else if (action === 'redefinir-senha') {
        /* O link aparece sempre, mesmo com o e-mail entregue: quem redefine
           senha costuma estar no telefone com a pessoa. */
        setLinks((l) => ({ ...l, [m.id]: d.link || '' }));
        notify(d.enviado ? `Link enviado para ${m.email}. Ele também está aí embaixo.` : `O e-mail não saiu (${d.motivo}). Copie o link e mande você mesmo.`, !d.enviado);
      } else {
        notify('Pronto.');
      }
      await carregar();
    } catch (e) { notify((e as Error).message, true); }
    finally { setOcupado(''); }
  }

  async function cadastrar(e: React.FormEvent) {
    e.preventDefault();
    if (criando) return;
    setCriando(true);
    try {
      const r = await fetch('/api/equipe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'criar', ...novo }),
      });
      const d = await r.json() as { ok?: boolean; id?: string; enviado?: boolean; link?: string; error?: string };
      if (!r.ok) throw new Error(d.error || 'Não foi possível cadastrar.');
      // Sem provedor de e-mail configurado, o link aparece para o admin repassar.
      if (d.link && d.id) setLinks((v) => ({ ...v, [d.id as string]: d.link as string }));
      notify(d.enviado ? 'Convite enviado por e-mail.' : 'Pessoa cadastrada. Copie o link do convite abaixo.');
      setNovo({ nome: '', email: '', papel: 'SDR', operacoes: [], verValores: false, editarTodos: false });
      await carregar();
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setCriando(false);
    }
  }

  if (erro) return <div className="form-error">{erro}</div>;
  if (!membros) return <div className="empty"><LoaderCircle className="spin" size={20} /><p>Carregando acessos…</p></div>;

  return (
    <div className="panel">
      <div className="panel-heading">
        <h3>Acesso ao sistema</h3>
        <span className="tiny muted">Não existe cadastro aberto: só quem está nesta lista entra.</span>
      </div>

      {!!envio && <p className={`acesso-envio ${envio.temChave ? '' : 'parado'}`}>
        <Mail size={13} />
        {envio.temChave
          ? <>Os convites saem de <b>{envio.remetente}</b>.</>
          : <>O envio de e-mail está parado: o convite vai ficar guardado e você copia o link para mandar.</>}
      </p>}

      {/* Quem JÁ está na equipe e não consegue entrar.
          Esta lista não existia: ela sai do documento do CRM, e não da tabela
          de contas — três closers estavam aqui dentro, com agenda e leads,
          sem nunca terem tido login, e nada na tela dizia isso. Cadastrar de
          novo pelo formulário abaixo criaria uma SEGUNDA ficha, vazia; por
          isso o botão daqui reaproveita o cadastro que já existe. */}
      {!!semAcesso.length && <div className="acesso-pendentes">
        <strong><AlertTriangle size={15} />{semAcesso.length === 1 ? '1 pessoa da equipe ainda não entra' : `${semAcesso.length} pessoas da equipe ainda não entram`}</strong>
        <p className="tiny muted">
          Elas já estão no CRM, com agenda e leads. Falta o e-mail e o convite — e é o mesmo
          cadastro, não uma pessoa nova.
        </p>
        <ul>
          {semAcesso.map((p) => <li key={p.id}>
            <div className="acesso-quem">
              <b>{p.nome}</b>
              <small>{p.funcao || p.papel}{p.operacoes.length ? ` · ${p.operacoes.join(', ')}` : ' · sem operação liberada'}</small>
            </div>
            <input type="email" placeholder="e-mail da pessoa" aria-label={`E-mail de ${p.nome}`}
              value={emails[p.id] ?? p.email ?? ''}
              onChange={(e) => setEmails((v) => ({ ...v, [p.id]: e.target.value }))} />
            <button type="button" className="btn primary" disabled={ocupado === p.id + 'liberar'}
              onClick={() => void liberar(p)}>
              {ocupado === p.id + 'liberar' ? <LoaderCircle className="spin" size={14} /> : <Mail size={14} />}
              Dar acesso e convidar
            </button>
            {!!links[p.id] && <button type="button" className="text-btn"
              onClick={() => void navigator.clipboard.writeText(links[p.id]).then(() => notify('Link copiado.'))}>
              <Copy size={13} />Copiar o link
            </button>}
          </li>)}
        </ul>
      </div>}

      <form className="settings-list" onSubmit={(e) => void cadastrar(e)}>
        <div className="team-card">
          <strong>Adicionar pessoa</strong>
          <div className="tiny muted" style={{ margin: '6px 0 16px' }}>
            Ela recebe um link para criar a própria senha. Você nunca vê nem digita a senha de ninguém.
          </div>
          <div className="form-grid">
            <label className="form-field">
              <span>Nome</span>
              <input required minLength={2} maxLength={120} value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} />
            </label>
            <label className="form-field">
              <span>E-mail</span>
              <input required type="email" maxLength={160} value={novo.email} onChange={(e) => setNovo({ ...novo, email: e.target.value })} />
            </label>
            <label className="form-field">
              <span>Papel</span>
              <select value={novo.papel} onChange={(e) => setNovo({ ...novo, papel: e.target.value, verValores: e.target.value === 'Closer' })}>
                {PAPEIS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <div className="form-field full">
              <span>Operações que ela enxerga</span>
              {operacoes.map((op) => (
                <label className="checkbox-field" key={op}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto', flex: '0 0 auto', padding: 0, margin: 0 }}
                    checked={novo.operacoes.includes(op)}
                    onChange={(e) => setNovo({ ...novo, operacoes: e.target.checked ? [...novo.operacoes, op] : novo.operacoes.filter((v) => v !== op) })}
                  />
                  {op}
                </label>
              ))}
              {!operacoes.length && <small>Crie uma operação antes de convidar alguém.</small>}
            </div>
            <div className="form-field full">
              <span>O que mais ela pode</span>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  style={{ width: 'auto', flex: '0 0 auto', padding: 0, margin: 0 }}
                  checked={novo.verValores}
                  onChange={(e) => setNovo({ ...novo, verValores: e.target.checked })}
                />
                Ver o valor das vendas dos leads dela (padrão para Closer)
              </label>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  style={{ width: 'auto', flex: '0 0 auto', padding: 0, margin: 0 }}
                  checked={novo.editarTodos}
                  onChange={(e) => setNovo({ ...novo, editarTodos: e.target.checked })}
                />
                Editar qualquer lead da operação, e não só os dela
              </label>
              <small>Todo mundo enxerga o quadro inteiro da operação. Exportar continua só com o administrador.</small>
            </div>
          </div>
          <button className="btn primary" style={{ marginTop: 18 }} disabled={criando || !novo.operacoes.length}>
            {criando ? <LoaderCircle className="spin" size={14} /> : <Mail size={14} />} Cadastrar e convidar
          </button>
        </div>
      </form>

      {/* --- as pessoas, em linha ------------------------------------------
          Uma linha por pessoa com tudo o que decide uma conversa de gestão:
          quem é, que cargo tem, se entra, quando entrou da última vez e o que
          produziu no mês. Antes isso estava em dois lugares que não se
          conversavam — o cartão da equipe (cargo, operação, números) saía do
          documento, e a conta (último acesso, convite, status) saía da tabela
          `users`. Duas listas com nomes repetidos e metades diferentes da
          mesma pessoa.
          A junção é por id OU por e-mail, porque conta criada pelo formulário
          nasce com id próprio e só o e-mail amarra as duas pontas. */}
      <div className="admin-pessoas">
        {membros.map((m) => {
          const doc = pessoaDoDocumento(m);
          const n = numerosDe(doc?.id || m.id);
          const aberto = menu === m.id;
          return <div className="admin-pessoa" key={m.id}>
            <div className="admin-pessoa-quem">
              <AvatarPessoa nome={doc?.name || m.name} tamanho={38} />
              <div>
                <strong>{doc?.name || m.name}</strong>
                <small>{m.email}</small>
              </div>
            </div>

            <div className="admin-pessoa-papeis">
              <span className="tag">{doc?.role || (m.role === 'admin' ? 'Administrador' : 'Membro')}</span>
              {!!doc && funcaoDe(doc) && funcaoDe(doc) !== doc.role && <span className="tag">{funcaoDe(doc)}</span>}
              {m.role === 'admin' && <span className="badge purple">Admin do sistema</span>}
            </div>

            <div className="admin-pessoa-estado">
              {!m.active
                ? <span className="badge red">Desativado</span>
                : !m.tem_senha
                  ? <span className="badge orange">Convite pendente</span>
                  : <span className="badge green">Ativo</span>}
              <small>Último acesso: {quando(m.last_login_at)}</small>
              {m.sessoes > 0 && <small>{m.sessoes} {m.sessoes === 1 ? 'sessão aberta' : 'sessões abertas'}</small>}
              {!!m.convite_expira && <small>Convite vale até {quando(m.convite_expira)}</small>}
            </div>

            <div className="admin-pessoa-numeros">
              <span><b>{n.calls}</b>calls no mês</span>
              <span><b>{n.wins}</b>vendas no mês</span>
            </div>

            {/* As ações ficam atrás de um botão: sete botões por linha, com seis
                pessoas na tela, é parede de botão — e os destrutivos ficariam
                ao lado dos corriqueiros. */}
            <div className="admin-pessoa-acoes">
              <button type="button" className="icon-btn" aria-label={`Ações de ${doc?.name || m.name}`}
                aria-haspopup="menu" aria-expanded={aberto} onClick={() => setMenu(aberto ? '' : m.id)}>
                <MoreHorizontal size={18} />
              </button>
              {aberto && <div className="admin-menu" role="menu">
                {!!onVerComo && !!doc && <button type="button" role="menuitem" onClick={() => {setMenu(''); onVerComo(doc);}}>
                  <Eye size={14} />Ver o CRM como {funcaoDe(doc) || doc.role}
                </button>}
                {!!onEditar && !!doc && <button type="button" role="menuitem" onClick={() => {setMenu(''); onEditar(doc);}}>
                  <UserCog size={14} />Editar cargo e função
                </button>}
                {!!onHorarios && !!doc && <button type="button" role="menuitem" onClick={() => {setMenu(''); onHorarios(doc);}}>
                  <CalendarClock size={14} />Ver e editar horários
                </button>}
                <button type="button" role="menuitem" disabled={!!ocupado || !m.active} onClick={() => {setMenu(''); void agir(m, 'convidar');}}>
                  <Mail size={14} />{m.tem_senha ? 'Reenviar convite' : 'Enviar convite'}
                </button>
                <button type="button" role="menuitem" disabled={!!ocupado || !m.active} onClick={() => {setMenu(''); void agir(m, 'redefinir-senha');}}>
                  <KeyRound size={14} />Gerar link de redefinir senha
                </button>
                {m.sessoes > 0 && <button type="button" role="menuitem" disabled={!!ocupado} onClick={() => {setMenu(''); void agir(m, 'encerrar-sessoes');}}>
                  <RefreshCw size={14} />Encerrar sessões
                </button>}
                {m.active
                  ? <button type="button" role="menuitem" className="perigo" disabled={!!ocupado || m.role === 'admin'}
                      onClick={() => {setMenu(''); void agir(m, 'desativar');}}><ShieldOff size={14} />Desativar o acesso</button>
                  : <button type="button" role="menuitem" disabled={!!ocupado}
                      onClick={() => {setMenu(''); void agir(m, 'reativar');}}><ShieldCheck size={14} />Reativar o acesso</button>}
              </div>}
            </div>

            {!!links[m.id] && <div className="admin-pessoa-link">
              <span>{links[m.id]}</span>
              <button type="button" className="text-btn"
                onClick={() => {void navigator.clipboard.writeText(links[m.id]); notify('Link copiado.');}}>
                <Copy size={13} />Copiar
              </button>
            </div>}
          </div>;
        })}
      </div>
    </div>
  );
}

type Painel = {
  runs: { platform: string; kind: string; started_at: string; finished_at: string | null; created: number; updated: number; skipped: number; error: string | null }[];
  porLinha: { platform: string; line: string; status: string; vendas: number; bruto: number; taxa: number; coprodutor: number; liquido: number }[];
  totais: { vendas: number; compradores: number; produtos: number; a_classificar: number; webhooks_recusados: number } | null;
  pendentes: { platform: string; external_id: string; name: string; price_cents: number; vendas: number }[];
};

const ROTULO: Record<string, string> = { MENTORIA: 'Mentoria', LTA: 'LTA', LTG: 'LTG', RATO_ADS: 'Rato Ads', A_CLASSIFICAR: 'A classificar' };

async function buscarPainel(): Promise<{ painel: Painel | null; erro: string }> {
  try {
    const r = await fetch('/api/sync', { cache: 'no-store' });
    const d = await r.json() as Painel & { error?: string };
    if (!r.ok) throw new Error(d.error || 'Não foi possível carregar.');
    return { painel: d, erro: '' };
  } catch (e) { return { painel: null, erro: (e as Error).message }; }
}

/** Importação das plataformas e o que está pendente de classificação. */
export function Dados({ notify }: { notify: (t: string, erro?: boolean) => void }) {
  const [p, setP] = useState<Painel | null>(null);
  const [erro, setErro] = useState('');
  const [rodando, setRodando] = useState('');

  const carregar = useCallback(async () => {
    const d = await buscarPainel();
    if (d.erro) setErro(d.erro); else setP(d.painel);
  }, []);

  useEffect(() => {
    let vivo = true;
    void (async () => { const d = await buscarPainel(); if (vivo) { if (d.erro) setErro(d.erro); else setP(d.painel); } })();
    return () => { vivo = false; };
  }, []);

  async function rodar(action: string, rotulo: string) {
    if (rodando) return;
    setRodando(action);
    try {
      const r = await fetch('/api/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
      });
      const d = await r.json() as Record<string, unknown> & { error?: string };
      if (!r.ok) throw new Error(d.error || 'Falhou.');
      notify(`${rotulo}: ${JSON.stringify(d)}`.slice(0, 160));
      await carregar();
    } catch (e) { notify((e as Error).message, true); }
    finally { setRodando(''); }
  }

  if (erro) return <div className="form-error">{erro}</div>;
  if (!p) return <div className="empty"><LoaderCircle className="spin" size={20} /><p>Carregando…</p></div>;

  const aprovadas = p.porLinha.filter((l) => l.status === 'aprovada');

  return (
    <>
      <div className="panel">
        <div className="panel-heading">
          <h3>Importação das plataformas</h3>
          <span className="tiny muted">
            {p.totais?.vendas ?? 0} vendas · {p.totais?.compradores ?? 0} compradores · {p.totais?.produtos ?? 0} produtos
          </span>
        </div>

        <div className="inline-actions">
          <button className="btn primary" disabled={!!rodando} onClick={() => void rodar('tudo', 'Importação completa')}>
            {rodando === 'tudo' ? <LoaderCircle className="spin" size={15} /> : <Download size={15} />} Importar tudo
          </button>
          <button className="btn" disabled={!!rodando} onClick={() => void rodar('produtos', 'Produtos')}>Só produtos</button>
          <button className="btn" disabled={!!rodando} onClick={() => void rodar('cakto', 'Cakto')}>Só Cakto</button>
          <button className="btn" disabled={!!rodando} onClick={() => void rodar('tmb', 'TMB')}>Só TMB</button>
          <button className="btn" disabled={!!rodando} onClick={() => void rodar('pipeline', 'Pipeline de mentoria')}>
            {rodando === 'pipeline' ? <LoaderCircle className="spin" size={15} /> : null} Montar pipeline de mentoria
          </button>
          <button className="btn" disabled={!!rodando} onClick={() => void rodar('reconciliar', 'Reconciliação')}>
            <RefreshCw size={15} /> Reconciliar 7 dias
          </button>
        </div>

        {!!p.totais?.webhooks_recusados && (
          <div className="note-box">
            <AlertTriangle size={14} /> {p.totais.webhooks_recusados} webhook(s) recusado(s) por assinatura inválida. Confira o segredo configurado na plataforma.
          </div>
        )}

        <div className="table-scroll">
          <table>
            <thead><tr>
                <th>Plataforma</th><th>Linha</th><th className="number">Vendas aprovadas</th>
                <th className="number">Bruto</th><th className="number">Taxa</th>
                <th className="number">Coprodutor</th><th className="number">Juro do parcelamento</th>
                <th className="number">Sua parte</th>
              </tr></thead>
            <tbody>
              {aprovadas.map((l) => {
                // O que o comprador pagou a mais para parcelar fica com a
                // plataforma: não é taxa, não é coprodução e não é dele. Sem
                // esta coluna as quatro primeiras não somavam a última, e a
                // linha parecia ter dinheiro sumido.
                const juro = l.bruto - l.taxa - l.coprodutor - l.liquido;
                return (
                  <tr key={`${l.platform}-${l.line}`}>
                    <td>{l.platform}</td>
                    <td><span className="tag">{ROTULO[l.line] ?? l.line}</span></td>
                    <td className="number">{l.vendas}</td>
                    <td className="number">{money(l.bruto)}</td>
                    <td className="number">{money(l.taxa)}</td>
                    <td className="number">{l.coprodutor > 0 ? money(l.coprodutor) : '—'}</td>
                    <td className="number">{juro > 0 ? money(juro) : '—'}</td>
                    <td className="number"><strong>{money(l.liquido)}</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="tiny muted">
          Bruto − taxa − coprodutor − juro do parcelamento = sua parte. Na Cakto, o juro de quem
          parcela fica com a plataforma: sai do bruto sem passar por você.
        </p>
      </div>

      {!!p.pendentes.length && (
        <div className="panel">
          <div className="panel-heading">
            <h3>Produtos a classificar</h3>
            <span className="tiny muted">Apareceram depois da aprovação. Enquanto não tiverem linha, as vendas deles não entram.</span>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Produto</th><th>Plataforma</th><th className="number">Preço</th><th className="number">Vendas</th></tr></thead>
              <tbody>
                {p.pendentes.map((x) => (
                  <tr key={`${x.platform}-${x.external_id}`}>
                    <td><strong>{x.name}</strong></td>
                    <td>{x.platform}</td>
                    <td className="number">{money(x.price_cents)}</td>
                    <td className="number">{x.vendas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Importar notify={notify} />

      <div className="panel">
        <div className="panel-heading"><h3>Últimas execuções</h3></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Quando</th><th>Plataforma</th><th>Tipo</th><th className="number">Criadas</th><th className="number">Atualizadas</th><th className="number">Fora do escopo</th><th>Erro</th></tr></thead>
            <tbody>
              {p.runs.map((r, i) => (
                <tr key={i}>
                  <td>{quando(r.started_at)}</td>
                  <td>{r.platform}</td>
                  <td>{r.kind}</td>
                  <td className="number">{r.created}</td>
                  <td className="number">{r.updated}</td>
                  <td className="number">{r.skipped}</td>
                  <td className={r.error ? 'red-text' : ''}>{r.error || (r.finished_at ? 'ok' : 'rodando…')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
