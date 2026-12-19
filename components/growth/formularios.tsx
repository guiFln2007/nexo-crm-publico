'use client';
/* Aquisição > Formulários, com os dados do servidor (`GET /api/formularios`).
   Nada aqui mora no navegador: o que a tela mostra é o que entrou no CRM. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BriefcaseBusiness, ChevronLeft, ClipboardList, Copy, ExternalLink, FileText, Flame, Layers3, ListChecks, Plus, RefreshCw, Search, Users } from 'lucide-react';
import { Candidatos, type DadosDeCandidatos } from './candidatos';
import type { EntradaDoPainel, Painel } from '@/lib/formularios';
import { GButton, GDialog, GEmpty, Metric, Person, Pill, SectionTitle } from './shared';

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const dia = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo' });
const origemDe = (e: EntradaDoPainel) => {
  const u = e.utm;
  const partes = [u.utm_source || e.origem, u.utm_medium, u.utm_campaign].filter(Boolean);
  return partes.length ? partes.join(' · ') : 'Direto';
};

function SeloScore({ e, corte }: { e: EntradaDoPainel; corte: number }) {
  if (e.score === null) return <Pill>Sem score</Pill>;
  const cor = e.score >= corte ? 'hot' : e.score >= 40 ? 'warm' : 'cold';
  return <Pill color={cor}>{e.score >= corte && <Flame size={12} />}{e.score}/100</Pill>;
}

export function Formularios({ operacao, abrirLead, notify }: { operacao: string; abrirLead: (dealId: string) => void; notify: (t: string, erro?: boolean) => void }) {
  const [painel, setPainel] = useState<Painel | null>(null), [erro, setErro] = useState(''), [carregando, setCarregando] = useState(true);
  const [vista, setVista] = useState<'formularios' | 'respostas' | 'candidatos'>('formularios'), [vagas, setVagas] = useState<DadosDeCandidatos | null>(null), [aberta, setAberta] = useState<EntradaDoPainel | null>(null);
  const [busca, setBusca] = useState(''), [form, setForm] = useState(''), [so, setSo] = useState(''), [etapa, setEtapa] = useState(''), [mostrar, setMostrar] = useState(30);

  const carregar = useCallback(async () => {
    setCarregando(true); setErro('');
    try {
      const r = await fetch(`/api/formularios${operacao ? `?operacao=${encodeURIComponent(operacao)}` : ''}`, { cache: 'no-store' });
      const d = await r.json() as Painel & { error?: string };
      if (!r.ok) throw new Error(d.error || 'Não foi possível carregar.');
      setPainel(d as Painel);
      // Candidatos: só dono e Administrador. Para os outros a rota responde 403 e a parte some.
      const rc = await fetch('/api/candidatos', { cache: 'no-store' }).catch(() => null);
      setVagas(rc && rc.ok ? await rc.json() as DadosDeCandidatos : null);
    } catch (e) { setErro(e instanceof Error ? e.message : 'Não foi possível carregar.'); }
    finally { setCarregando(false); }
  }, [operacao]);
  useEffect(() => { carregar(); }, [carregar]);

  const linhas = useMemo(() => {
    if (!painel) return [];
    const q = busca.trim().toLocaleLowerCase('pt-BR'), digitos = busca.replace(/\D/g, '');
    return painel.entradas.filter(e =>
      (!form || e.formulario === form) && (!etapa || e.etapaNome === etapa) &&
      (!so || (so === 'quentes' ? e.quente : so === 'ultimas' ? !e.reenvio : true)) &&
      (!q || `${e.nome} ${e.email ?? ''} ${e.instagram ?? ''}`.toLocaleLowerCase('pt-BR').includes(q) || (digitos.length >= 4 && (e.telefone ?? '').includes(digitos))));
  }, [painel, busca, form, so, etapa]);

  const copiar = async (caminho: string) => {
    try { await navigator.clipboard.writeText(`${window.location.origin}${caminho}`); notify('Link copiado.'); }
    catch { notify('Não deu para copiar. O link é ' + window.location.origin + caminho, true); }
  };
  const verTodas = (filtro: Partial<{ form: string; so: string }> = {}) => { setForm(filtro.form ?? ''); setSo(filtro.so ?? ''); setBusca(''); setEtapa(''); setMostrar(30); setVista('respostas'); };

  if (carregando && !painel) return <div className="g-empty">Carregando formulários…</div>;
  if (erro && !painel) return <GEmpty title="Não deu para abrir os formulários" text={erro} action={<GButton onClick={carregar}><RefreshCw size={15} />Tentar de novo</GButton>} />;
  if (!painel) return null;
  const { totais, corteQuente, criterioQuente } = painel;
  const etapas = [...new Set(painel.entradas.map(e => e.etapaNome))].sort();

  return <div className="growth formularios">
    <div className="g-area-top"><div className="g-tabs" role="tablist" aria-label="Área de formulários">
      <button role="tab" aria-selected={vista === 'formularios'} onClick={() => setVista('formularios')}><ClipboardList size={16} />Meus formulários<span>{totais.formularios}</span></button>
      <button role="tab" aria-selected={vista === 'respostas'} onClick={() => verTodas()}><ListChecks size={16} />Respostas<span>{totais.respostas}</span></button>
      {vagas && <button role="tab" aria-selected={vista === 'candidatos'} onClick={() => setVista('candidatos')}><BriefcaseBusiness size={16} />Candidatos<span>{vagas.formulario.total}</span></button>}
    </div><div className="g-area-actions">
      <GButton onClick={carregar} disabled={carregando} aria-label="Atualizar"><RefreshCw size={15} />{carregando ? 'Atualizando…' : 'Atualizar'}</GButton>
      <GButton primary disabled title="Em breve: por enquanto cada formulário é publicado pelo time técnico."><Plus size={16} />Criar formulário · em breve</GButton>
    </div></div>

    <div className="g-metrics">
      <Metric label="Pessoas na base" value={totais.pessoas} foot="Contatos únicos que preencheram" icon={Users} />
      <Metric label="Respostas recebidas" value={totais.respostas} foot="Cada envio conta, inclusive reenvio" icon={ClipboardList} color="cyan" />
      <Metric label="Interesse quente" value={totais.quentes} foot={criterioQuente} icon={Flame} color="amber" />
      <Metric label="Formulários" value={totais.formularios + (vagas ? 1 : 0)} foot="Ativos nas suas operações" icon={Layers3} color="green" />
    </div>

    {vista === 'formularios' ? <>
      <SectionTitle title="Suas portas de entrada" subtitle="Cada formulário cria o lead direto no pipeline, sem duplicar quem já está no CRM." />
      {painel.formularios.length ? <div className="g-form-cards">{painel.formularios.map(f =>
        <article className="g-form-card g-violet" key={f.nome} data-formulario={f.nome}>
          <div className="g-card-top"><span className="g-symbol"><FileText size={23} /></span><Pill color="green">Ativo</Pill></div>
          <small className="g-kind-label">{f.operacao}</small><h3>{f.nome}</h3>
          <p>{f.link ? 'Página pública servida pelo CRM.' : 'Página externa, que envia para o CRM por token.'} Criado em {dia(f.criadoEm)}.</p>
          {f.link && <div className="g-link-publico"><code>{typeof window !== 'undefined' ? window.location.host : ''}{f.link}</code>
            <button className="icon-btn" aria-label={`Copiar link de ${f.nome}`} title="Copiar link" onClick={() => copiar(f.link!)}><Copy size={15} /></button>
            <a className="icon-btn" aria-label={`Abrir ${f.nome}`} title="Abrir" href={f.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /></a></div>}
          <div className="g-card-count"><strong>{f.pessoas}<small>{f.pessoas === 1 ? 'pessoa' : 'pessoas'}</small></strong>{f.temScore && <span><Flame size={14} />{f.quentes} {f.quentes === 1 ? 'quente' : 'quentes'}</span>}</div>
          <div className="g-card-meta"><span>{f.respostas} {f.respostas === 1 ? 'resposta' : 'respostas'}</span>{f.temScore && <span>score 0 a 100</span>}</div>
          <div className="g-card-buttons"><GButton onClick={() => verTodas({ form: f.nome })}>Ver respostas<ArrowRight size={15} /></GButton></div>
        </article>)}
        {vagas && <article className="g-form-card g-cyan" data-formulario={vagas.formulario.nome}>
          <div className="g-card-top"><span className="g-symbol"><BriefcaseBusiness size={23} /></span><Pill color="green">Ativo</Pill></div>
          <small className="g-kind-label">Recrutamento · só administradores</small><h3>{vagas.formulario.nome}</h3>
          <p>Candidaturas para SDR e Closer. Vão para a base Candidatos, fora do pipeline e das métricas de venda. Criado em {dia(vagas.formulario.criadoEm)}.</p>
          <div className="g-link-publico"><code>{typeof window !== 'undefined' ? window.location.host : ''}{vagas.formulario.link}</code>
            <button className="icon-btn" aria-label={`Copiar link de ${vagas.formulario.nome}`} title="Copiar link" onClick={() => copiar(vagas.formulario.link)}><Copy size={15} /></button>
            <a className="icon-btn" aria-label={`Abrir ${vagas.formulario.nome}`} title="Abrir" href={vagas.formulario.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /></a></div>
          <div className="g-card-count"><strong>{vagas.formulario.total}<small>{vagas.formulario.total === 1 ? 'candidatura' : 'candidaturas'}</small></strong></div>
          <div className="g-card-meta">{Object.entries(vagas.vagas).map(([k, v]) => <span key={k}>{vagas.formulario.porVaga[k] ?? 0} para {v}</span>)}</div>
          <div className="g-card-buttons"><GButton onClick={() => setVista('candidatos')}>Ver candidatos<ArrowRight size={15} /></GButton></div>
        </article>}</div> : <GEmpty title="Nenhum formulário nas suas operações" text="O Projeto 0 aos 100k pertence à operação Mentoria AdsBorba." />}

      <section className="g-panel g-entradas"><SectionTitle title="Entradas recentes" subtitle="Quem preencheu por último, e onde o lead está agora." action={<button className="text-btn" onClick={() => verTodas()}>Ver todas <ArrowRight size={14} /></button>} />
        {painel.entradas.length ? <div className="g-recent">{painel.entradas.slice(0, 6).map(e =>
          <div className="g-entrada" key={e.id} data-entrada={e.dealId}>
            <button className="g-person-link" onClick={() => setAberta(e)}><Person name={e.nome} subtitle={`${e.formulario} · ${origemDe(e)}`} /></button>
            <SeloScore e={e} corte={corteQuente} /><Pill>{e.etapaNome}</Pill><small>{quando(e.em)}</small>
            <button className="text-btn" onClick={() => abrirLead(e.dealId)}>Abrir lead <ArrowRight size={13} /></button>
          </div>)}</div> : <GEmpty title="Nenhuma resposta ainda" text="Quando alguém preencher, a pessoa aparece aqui e já entra no pipeline em Em conversa." />}
      </section>
    </> : vista === 'candidatos' && vagas ? <Candidatos dados={vagas} voltar={() => setVista('formularios')} recarregar={carregar} notify={notify} />
    : <section className="g-panel g-base-panel">
      <SectionTitle title="Todas as respostas" subtitle={`${linhas.length} de ${totais.respostas}. Quente: ${criterioQuente.toLowerCase()}.`} action={<button className="text-btn" onClick={() => setVista('formularios')}><ChevronLeft size={14} /> Formulários</button>} />
      <div className="g-filters">
        <label className="g-search"><Search size={16} /><input aria-label="Buscar nas respostas" placeholder="Buscar nome, e-mail, @ ou telefone…" value={busca} onChange={e => { setBusca(e.target.value); setMostrar(30); }} /></label>
        <select aria-label="Formulário" value={form} onChange={e => setForm(e.target.value)}><option value="">Todos os formulários</option>{painel.formularios.map(f => <option key={f.nome}>{f.nome}</option>)}</select>
        <select aria-label="Quais respostas" value={so} onChange={e => setSo(e.target.value)}><option value="">Todas as respostas</option><option value="quentes">Só interesse quente</option><option value="ultimas">Só o envio mais recente de cada pessoa</option></select>
        <select aria-label="Etapa no pipeline" value={etapa} onChange={e => setEtapa(e.target.value)}><option value="">Todas as etapas</option>{etapas.map(x => <option key={x}>{x}</option>)}</select>
      </div>
      {linhas.length ? <><div className="g-table-scroll"><table className="g-table"><thead><tr><th>Pessoa</th><th>Formulário</th><th>Score</th><th>Origem</th><th>Etapa</th><th>Chegou</th><th><span className="sr-only">Ações</span></th></tr></thead><tbody>
        {linhas.slice(0, mostrar).map(e => <tr key={e.id} data-entrada={e.dealId}>
          <td><button className="g-person-link" onClick={() => setAberta(e)}><Person name={e.nome} subtitle={[e.telefone, e.email].filter(Boolean).join(' · ')} /></button></td>
          <td>{e.formulario}{e.reenvio && <small className="g-reenvio"> · reenvio</small>}</td>
          <td><SeloScore e={e} corte={corteQuente} /></td><td>{origemDe(e)}</td><td>{e.etapaNome}</td><td>{quando(e.em)}</td>
          <td><div className="g-acoes"><button className="text-btn" onClick={() => setAberta(e)}>Respostas</button><button className="text-btn" onClick={() => abrirLead(e.dealId)}>Abrir lead</button></div></td>
        </tr>)}</tbody></table></div>
        {linhas.length > mostrar && <div className="g-table-footer"><GButton onClick={() => setMostrar(m => m + 30)}>Mostrar mais {Math.min(30, linhas.length - mostrar)}</GButton></div>}</>
        : <GEmpty title="Nada com esses filtros" text="Tire um filtro ou mude a busca." />}
    </section>}

    {aberta && <GDialog kicker="RESPOSTAS DO FORMULÁRIO" title={aberta.nome} subtitle={`${aberta.formulario} · ${quando(aberta.em)}${aberta.reenvio ? ' · reenvio' : ''}`} onClose={() => setAberta(null)} wide>
      <div className="g-resposta-topo"><SeloScore e={aberta} corte={corteQuente} /><Pill>{aberta.etapaNome}</Pill><span>{origemDe(aberta)}</span></div>
      <dl className="g-respostas">
        {aberta.telefone && <><dt>WhatsApp</dt><dd>{aberta.telefone}</dd></>}
        {aberta.email && <><dt>E-mail</dt><dd>{aberta.email}</dd></>}
        {aberta.instagram && <><dt>Instagram</dt><dd>@{aberta.instagram}</dd></>}
        {aberta.respostas.map(([p, r]) => <React.Fragment key={p}><dt>{p}</dt><dd>{r}</dd></React.Fragment>)}
        {Object.keys(aberta.utm).length > 0 && <><dt>UTM</dt><dd>{Object.entries(aberta.utm).map(([k, v]) => `${k}=${v}`).join(' · ')}</dd></>}
      </dl>
      {!aberta.respostas.length && <p className="g-muted-text">Este formulário manda só o contato, sem perguntas.</p>}
      <div className="g-dialog-actions"><GButton onClick={() => setAberta(null)}>Fechar</GButton><GButton primary onClick={() => { const id = aberta.dealId; setAberta(null); abrirLead(id); }}>Abrir lead<ArrowRight size={15} /></GButton></div>
    </GDialog>}
  </div>;
}
