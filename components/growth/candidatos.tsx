'use client';
/* A base Candidatos (vagas de SDR e Closer), dentro de Aquisição > Formulários.
   Só o dono e os Administradores recebem estes dados: `/api/candidatos` recusa
   o resto, e a aba nem aparece. Candidato não é lead: nada aqui toca o pipeline. */
import React, { useMemo, useState } from 'react';
import { ChevronLeft, MessageCircle, Search } from 'lucide-react';
import type { Candidato } from '@/lib/candidatos';
import { GButton, GDialog, GEmpty, Person, Pill, SectionTitle } from './shared';

export type DadosDeCandidatos = {
  formulario: { nome: string; link: string; criadoEm: string; total: number; porVaga: Record<string, number> };
  vagas: Record<string, string>;
  status: string[];
  candidatos: Candidato[];
};

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const whatsapp = (d: string) => `https://wa.me/55${d.replace(/\D/g, '')}`;
const telefone = (d: string) => d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : d;
const COR: Record<string, string> = { 'Novo': 'cyan', 'Em análise': 'amber', 'Entrevista': 'violet', 'Aprovado': 'green', 'Reprovado': 'muted' };

export function Candidatos({ dados, voltar, recarregar, notify }: { dados: DadosDeCandidatos; voltar: () => void; recarregar: () => Promise<void>; notify: (t: string, erro?: boolean) => void }) {
  const [vaga, setVaga] = useState(''), [status, setStatus] = useState(''), [busca, setBusca] = useState(''), [mostrar, setMostrar] = useState(30);
  const [aberto, setAberto] = useState<Candidato | null>(null), [obs, setObs] = useState(''), [salvando, setSalvando] = useState(false);

  const linhas = useMemo(() => {
    const q = busca.trim().toLocaleLowerCase('pt-BR'), dig = busca.replace(/\D/g, '');
    return dados.candidatos.filter(c => (!vaga || c.vaga === vaga) && (!status || c.status === status) &&
      (!q || `${c.nome} ${c.email} ${c.cidade} ${c.perfil}`.toLocaleLowerCase('pt-BR').includes(q) || (dig.length >= 4 && c.whatsapp.includes(dig))));
  }, [dados, vaga, status, busca]);

  const gravar = async (c: Candidato, campos: { status?: string; observacoes?: string }) => {
    setSalvando(true);
    try {
      const r = await fetch('/api/candidatos', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id, ...campos }) });
      const d = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) throw new Error(d.error || 'Não deu para gravar.');
      notify(campos.status ? `${c.nome.split(' ')[0]}: ${campos.status}.` : 'Observações gravadas.');
      if (aberto?.id === c.id) setAberto({ ...aberto, ...campos } as Candidato);
      await recarregar();
    } catch (e) { notify(e instanceof Error ? e.message : 'Não deu para gravar.', true); }
    finally { setSalvando(false); }
  };
  const abrir = (c: Candidato) => { setAberto(c); setObs(c.observacoes); };
  const SelectStatus = ({ c }: { c: Candidato }) => <select aria-label={`Status de ${c.nome}`} value={c.status} disabled={salvando} onChange={e => void gravar(c, { status: e.target.value })}>{dados.status.map(s => <option key={s}>{s}</option>)}</select>;

  return <><section className="g-panel g-base-panel g-candidatos">
    <SectionTitle title="Candidatos" subtitle={`${linhas.length} de ${dados.formulario.total}. Base separada: candidato não entra no pipeline nem nas métricas de venda.`} action={<button className="text-btn" onClick={voltar}><ChevronLeft size={14} /> Formulários</button>} />
    <div className="g-filters">
      <label className="g-search"><Search size={16} /><input aria-label="Buscar candidatos" placeholder="Buscar nome, e-mail, cidade ou telefone…" value={busca} onChange={e => { setBusca(e.target.value); setMostrar(30); }} /></label>
      <select aria-label="Vaga" value={vaga} onChange={e => setVaga(e.target.value)}><option value="">Todas as vagas</option>{Object.entries(dados.vagas).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos os status</option>{dados.status.map(s => <option key={s}>{s}</option>)}</select>
    </div>
    {linhas.length ? <><div className="g-table-scroll"><table className="g-table"><thead><tr><th>Candidato</th><th>Vaga</th><th>Cidade</th><th>Status</th><th>Chegou</th><th><span className="sr-only">Ações</span></th></tr></thead><tbody>
      {linhas.slice(0, mostrar).map(c => <tr key={c.id} data-candidato={c.id}>
        <td><button className="g-person-link" onClick={() => abrir(c)}><Person name={c.nome} subtitle={[telefone(c.whatsapp), c.email].join(' · ')} /></button></td>
        <td><Pill color={c.vaga === 'closer' ? 'violet' : 'cyan'}>{dados.vagas[c.vaga] ?? c.vaga}</Pill></td>
        <td>{c.cidade}</td><td><SelectStatus c={c} /></td><td>{quando(c.em)}</td>
        <td><div className="g-acoes"><button className="text-btn" onClick={() => abrir(c)}>Respostas</button><a className="text-btn" href={whatsapp(c.whatsapp)} target="_blank" rel="noopener noreferrer"><MessageCircle size={13} />WhatsApp</a></div></td>
      </tr>)}</tbody></table></div>
      {linhas.length > mostrar && <div className="g-table-footer"><GButton onClick={() => setMostrar(m => m + 30)}>Mostrar mais {Math.min(30, linhas.length - mostrar)}</GButton></div>}</>
      : <GEmpty title={dados.formulario.total ? 'Nada com esses filtros' : 'Nenhuma candidatura ainda'} text={dados.formulario.total ? 'Tire um filtro ou mude a busca.' : `Quem se candidatar em ${dados.formulario.link} aparece aqui, com todas as respostas.`} />}
  </section>

    {aberto && <GDialog kicker="CANDIDATURA" title={aberto.nome} subtitle={`Vaga de ${dados.vagas[aberto.vaga] ?? aberto.vaga} · ${quando(aberto.em)}`} onClose={() => setAberto(null)} wide>
      <div className="g-resposta-topo"><Pill color={COR[aberto.status] ?? 'muted'}>{aberto.status}</Pill><span>{aberto.cidade}</span>{aberto.origem && <span>{aberto.origem}</span>}</div>
      <dl className="g-respostas">
        <dt>WhatsApp</dt><dd>{telefone(aberto.whatsapp)}</dd>
        <dt>E-mail</dt><dd>{aberto.email}</dd>
        <dt>Instagram ou LinkedIn</dt><dd>{aberto.perfil}</dd>
        {aberto.respostas.map(([p, r], i) => <React.Fragment key={i}><dt>{p}</dt><dd>{r}</dd></React.Fragment>)}
        {Object.keys(aberto.utm).length > 0 && <><dt>UTM</dt><dd>{Object.entries(aberto.utm).map(([k, v]) => `${k}=${v}`).join(' · ')}</dd></>}
      </dl>
      <label className="g-field g-full"><span>Status</span><SelectStatus c={aberto} /></label>
      <label className="g-field g-full"><span>Observações</span><textarea aria-label="Observações" rows={4} value={obs} onChange={e => setObs(e.target.value)} placeholder="O que ficou da análise ou da entrevista." /></label>
      <div className="g-dialog-actions"><a className="btn" href={whatsapp(aberto.whatsapp)} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} />WhatsApp</a>
        <GButton primary disabled={salvando || obs === aberto.observacoes} onClick={() => void gravar(aberto, { observacoes: obs })}>Gravar observações</GButton></div>
    </GDialog>}
  </>;
}
