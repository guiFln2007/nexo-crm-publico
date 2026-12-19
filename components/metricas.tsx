'use client';
// Métricas por SDR, por closer e da operação.
//
// A tela mostra como cada número é contado (no title de cada coluna), porque
// métrica sem definição vira discussão: "call feita" e "call marcada" não são a
// mesma coisa, e quem vai ser cobrado por elas precisa saber qual é qual.
//
// Vendedor abre e vê só a própria linha — o recorte vem pronto do servidor.
import {DateRangePicker} from './date-range-picker';
import {periodRange,type PeriodFilter} from '@/lib/period';
import { useCallback, useEffect, useState } from 'react';
import {Folder, BarChart3, LoaderCircle, TriangleAlert } from 'lucide-react';

type Temperaturas = { frio: number; aquecido: number; quente: number };
type Motivo = { motivo: string; n: number };
type Sdr = {
  id: string; nome: string; conversas: number; qualificados: number; temperatura: Temperaturas;
  callsMarcadas: number; callsFeitas: number; noShow: number; taxaNoShow: number; devolvidas: number; motivosDevolucao: Motivo[];
  wins: number; valorGeradoCents: number; primeiraRespostaMin: number | null;
};
type Closer = {
  id: string; nome: string; callsFeitas: number; noShow: number; taxaNoShow: number; wins: number; losses: number; emFup: number;
  motivosLoss: Motivo[]; conversao: number; valorVendidoCents: number; ticketMedioCents: number;
  minutosAteWin: number | null; reembolsos: number; chargebacks: number; estornadoCents: number; fupsAtrasados: number;
  winsMentoria: number; winsDownsell: number;
  valorMentoriaCents: number; valorDownsellCents: number; taxaDownsell: number;
};
type Resposta = {
  escopo: 'equipe' | 'proprio'; de: string; ate: string; operacoes: string[];
  /** Data em que a operação passou a contar, quando existe corte. */
  metricasDesde?: string | null;
  sdrs: Sdr[]; closers: Closer[];
  funil: { leads: number; qualificados: number; callsMarcadas: number; callsFeitas: number; wins: number };
  origens: { origem: string; leads: number; qualificados: number; wins: number; valorCents: number; conversao: number; importados: number }[];
  leadsParados: { id: string; contato: string; dono: string; stage: string; diasParado: number }[];
  comissoes: { configurada: boolean; linhas: { id: string; nome: string; papel: string; baseCents: number; percent: number; valorCents: number }[]; totalCents: number };
  totais: { leads: number; wins: number; vendasImportadas: number; valorCents: number; valorImportadoCents: number; estornadoCents: number };
};

const money = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const ETAPA: Record<string, string> = {
  conversation: 'Em conversa', booking: 'Marcando call', scheduled: 'Call agendada',
  followup: 'Follow-up', won: 'Ganho', lost: 'Perdido',
};

/** Minuto vira "2h 10" porque ninguém lê 130 minutos. */
function duracao(min: number | null) {
  if (min === null) return '—';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 24) return m ? `${h}h ${m}` : `${h}h`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

const hoje = () => new Date().toISOString().slice(0, 10);
const diasAtras = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

export function Metricas() {
  // O mesmo seletor do resto do CRM. Antes esta tela tinha os seus próprios
  // campos De/Até e botões de 7/30/90 dias: duas formas de escolher período no
  // mesmo produto, e só aqui sem "Hoje", "Este mês" e "Mês passado".
  const [periodo, setPeriodo] = useState<PeriodFilter>({ period: '30', from: '', to: '' });
  const faixa = periodRange(periodo);
  const de = faixa.from || diasAtras(30);
  const ate = faixa.to || hoje();
  const [operacao, setOperacao] = useState('');
  const [dados, setDados] = useState<Resposta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  const buscar = useCallback(async () => {
    setErro('');
    try {
      const q = new URLSearchParams({ de, ate });
      if (operacao) q.set('operacao', operacao);
      const r = await fetch(`/api/metricas?${q}`, { cache: 'no-store' });
      const d = await r.json() as Resposta & { error?: string };
      if (!r.ok) throw new Error(d.error || 'Não foi possível carregar as métricas.');
      setDados(d);
    } catch (e) { setErro((e as Error).message); }
    finally { setCarregando(false); }
  }, [de, ate, operacao]);

  useEffect(() => { void buscar(); }, [buscar]);

  if (carregando) return <div className="empty"><LoaderCircle className="spin" size={22} /><p>Somando…</p></div>;

  const equipe = dados?.escopo === 'equipe';
  const f = dados?.funil;

  return (
    <>
      {erro && <div className="form-error">{erro}</div>}

      {/* Quem abre o painel depois de um reset vê número pequeno e desconfia da
          ferramenta. Dizer a data na própria tela é mais barato do que explicar
          de novo para cada pessoa da equipe. */}
      {dados?.metricasDesde && (
        <div className="demo-strip">
          <span>Contando desde <b>{new Date(dados.metricasDesde).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'long', timeStyle: 'short' })}</b>. O que é anterior continua no histórico do lead e no Financeiro.</span>
        </div>
      )}

      <div className="filterbar">
        <DateRangePicker value={periodo} onChange={setPeriodo} />
        {/* Com uma operação só, o seletor é uma caixa que nunca muda nada. */}
        {(dados?.operacoes ?? []).length > 1 && (
          <div className="filter-group">
            <Folder size={15} />
            <label className="sr-only" htmlFor="metricas-operacao">Operação</label>
            <select id="metricas-operacao" value={operacao} onChange={(e) => setOperacao(e.target.value)}>
              <option value="">Todas as operações</option>
              {(dados?.operacoes ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        )}
      </div>

      {equipe && f && (
        <div className="metrics-grid">
          <article className="metric"><div className="metric-top"><span>Leads</span></div><div className="metric-value">{f.leads}</div><div className="metric-foot"><span>{f.qualificados} qualificados</span></div></article>
          <article className="metric"><div className="metric-top"><span>Calls marcadas</span></div><div className="metric-value">{f.callsMarcadas}</div><div className="metric-foot"><span>{f.callsFeitas} aconteceram</span></div></article>
          <article className="metric"><div className="metric-top"><span>Fechamentos</span></div><div className="metric-value">{f.wins}</div><div className="metric-foot"><span>{f.callsFeitas ? Math.round((f.wins / f.callsFeitas) * 100) : 0}% das calls feitas</span></div></article><article className="metric"><div className="metric-top"><span>Entrou sozinho</span></div><div className="metric-value">{dados.totais.vendasImportadas}</div><div className="metric-foot"><span>{money(dados.totais.valorImportadoCents)} · compra direta, sem call</span></div></article>
          <article className="metric"><div className="metric-top"><span>Fechado pela equipe</span></div><div className="metric-value">{money(dados.totais.valorCents)}</div><div className="metric-foot"><span>{dados.totais.estornadoCents ? `${money(dados.totais.estornadoCents)} estornado` : 'sem estorno'}</span></div></article>
        </div>
      )}

      <div className="panel">
        <div className="panel-heading"><h3>SDR</h3><span className="tiny muted">Lead que chegou para ele no período, e o que virou.</span></div>
        {!dados?.sdrs.length ? <div className="empty"><p>Nenhum SDR com movimento no período.</p></div> : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Pessoa</th>
                  <th className="number" title="Leads em que ele é o SDR, que entraram no período">Conversas</th>
                  <th title="Lead que passou de 'em conversa'. A temperatura é a leitura dele.">Qualificados</th>
                  <th className="number" title="Reuniões criadas no período para leads dele">Marcadas</th>
                  <th className="number" title="Reuniões que aconteceram (status Realizada)">Feitas</th>
                  <th className="number" title="Calls marcadas por ele em que o lead não apareceu (botão No-show); no histórico antigo, call cancelada depois da hora ou lead perdido por não comparecer">No-show</th>
                  <th className="number" title="No-show sobre as calls que ele marcou">No-show %</th>
                  <th className="number" title="Calls que o closer devolveu, com motivo">Devolvidas</th>
                  <th className="number" title="Leads dele fechados no período">WIN</th>
                  <th className="number" title="Venda da plataforma vinculada ao lead; sem ela, o valor digitado">Valor gerado</th>
                  <th className="number" title="Mediana entre a primeira mensagem do lead e a primeira resposta">1ª resposta</th>
                </tr>
              </thead>
              <tbody>
                {dados.sdrs.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.nome}</strong></td>
                    <td className="number">{s.conversas}</td>
                    {/* Só o número. Os selos de temperatura empilhavam embaixo
                        dele e esticavam a linha, desalinhando a tabela inteira
                        — e "sem leitura" aparecia em quase todo lead novo. A
                        temperatura continua no card e na ficha do lead. */}
                    <td className="number">{s.qualificados}</td>
                    <td className="number">{s.callsMarcadas}</td>
                    <td className="number">{s.callsFeitas}</td>
                    <td className="number">{s.noShow}</td>
                    <td className="number">{s.taxaNoShow}%</td>
                    <td className="number" title={s.motivosDevolucao.map((m) => `${m.n}× ${m.motivo}`).join('\n')}>
                      {s.devolvidas}
                      {!!s.motivosDevolucao.length && <div className="tiny muted">{s.motivosDevolucao[0].motivo}</div>}
                    </td>
                    <td className="number">{s.wins}</td>
                    <td className="number">{money(s.valorGeradoCents)}</td>
                    <td className="number">{duracao(s.primeiraRespostaMin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-heading"><h3>Closer</h3><span className="tiny muted">Da call ao fechamento — e o que voltou depois.</span></div>
        {!dados?.closers.length ? <div className="empty"><p>Nenhum closer com movimento no período.</p></div> : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Pessoa</th>
                  <th className="number">Calls feitas</th>
                  <th className="number" title="Calls na agenda dele em que o lead não apareceu">No-show</th>
                  <th className="number" title="No-show sobre as calls que ele recebeu no período">No-show %</th>
                  <th className="number">WIN</th>
                  <th className="number">LOSS</th>
                  <th className="number" title="Leads dele parados em follow-up agora">Em FUP</th>
                  <th className="number" title="Follow-up com data de retorno já vencida">FUP atrasado</th>
                  <th className="number" title="WIN dividido por call feita">Conversão</th>
                  <th className="number">Valor vendido</th>
                  <th className="number" title="WIN de Mentoria AdsBorba: quantidade e valor líquido">Mentoria</th>
                  <th className="number" title="WIN de Low Ticket Global fechado como downsell na call">Downsell</th>
                  <th className="number" title="Quanto dos WIN dele é downsell">% downsell</th>
                  <th className="number">Ticket médio</th>
                  <th className="number" title="Mediana entre a última call realizada e o fechamento">Call → WIN</th>
                  <th className="number" title="Reembolso e chargeback de vendas creditadas a ele">Devolvido</th>
                  <th title="Os motivos mais frequentes de perda">Perdeu por</th>
                </tr>
              </thead>
              <tbody>
                {dados.closers.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.nome}</strong></td>
                    <td className="number">{c.callsFeitas}</td>
                    <td className="number">{c.noShow}</td>
                    <td className="number">{c.taxaNoShow}%</td>
                    <td className="number">{c.wins}</td>
                    <td className="number">{c.losses}</td>
                    <td className="number">{c.emFup}</td>
                    <td className="number">{c.fupsAtrasados ? <span style={{ color: '#e49aa8' }}>{c.fupsAtrasados}</span> : 0}</td>
                    <td className="number">{c.conversao}%</td>
                    <td className="number">{money(c.valorVendidoCents)}</td><td className="number">{c.winsMentoria}<small>{money(c.valorMentoriaCents)}</small></td><td className="number">{c.winsDownsell}<small>{money(c.valorDownsellCents)}</small></td><td className="number">{c.wins ? `${c.taxaDownsell}%` : "—"}</td>
                    <td className="number">{money(c.ticketMedioCents)}</td>
                    <td className="number">{duracao(c.minutosAteWin)}</td>
                    <td className="number" title={`${c.reembolsos} reembolso · ${c.chargebacks} chargeback`}>
                      {c.estornadoCents ? money(c.estornadoCents) : '—'}
                    </td>
                    <td>
                      <div className="card-tag-row">
                        {c.motivosLoss.slice(0, 3).map((m) => <span className="tag" key={m.motivo}>{m.motivo} · {m.n}</span>)}
                        {!c.motivosLoss.length && <span className="tiny muted">—</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {equipe && !!dados.origens.length && (
        <div className="panel">
          <div className="panel-heading"><h3>De onde veio o lead</h3><span className="tiny muted">E quanto cada origem converte.</span></div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Origem</th><th className="number">Leads</th><th className="number" title="Já chegaram comprados: não entram na conversão">Compra direta</th><th className="number">Qualificados</th><th className="number">WIN</th><th className="number" title="Fechamentos sobre os leads que foram trabalhados">Conversão</th><th className="number">Valor</th></tr></thead>
              <tbody>
                {dados.origens.map((o) => (
                  <tr key={o.origem}>
                    <td>{o.origem}</td>
                    <td className="number">{o.leads}</td>
                    <td className="number">{o.importados || '—'}</td>
                    <td className="number">{o.qualificados}</td>
                    <td className="number">{o.wins}</td>
                    <td className="number">{o.conversao}%</td>
                    <td className="number">{money(o.valorCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-heading">
          <h3>Comissão do período</h3>
          <span className="tiny muted">
            {dados?.comissoes.configurada
              ? 'Sobre venda paga, já descontado o que foi estornado.'
              : 'Preencha os percentuais em Administração → Divisão e comissões. Enquanto estiver vazio, nada é calculado.'}
          </span>
        </div>
        {dados?.comissoes.configurada && dados.comissoes.linhas.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Pessoa</th><th>Papel</th><th className="number">Base</th><th className="number">%</th><th className="number">Comissão</th></tr></thead>
              <tbody>
                {dados.comissoes.linhas.map((l) => (
                  <tr key={`${l.id}:${l.papel}`}>
                    <td><strong>{l.nome}</strong></td><td>{l.papel}</td>
                    <td className="number">{money(l.baseCents)}</td>
                    <td className="number">{l.percent}%</td>
                    <td className="number"><strong>{money(l.valorCents)}</strong></td>
                  </tr>
                ))}
                <tr><td colSpan={4} className="number"><strong>Total</strong></td><td className="number"><strong>{money(dados.comissoes.totalCents)}</strong></td></tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty"><div className="empty-icon"><BarChart3 size={20} /></div><p>Sem comissão calculada para este período.</p></div>
        )}
      </div>

      {equipe && !!dados.leadsParados.length && (
        <div className="panel">
          <div className="panel-heading">
            <h3>Leads parados</h3>
            <span className="tiny muted"><TriangleAlert size={12} /> Sem nenhum movimento há mais de 2 dias.</span>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Lead</th><th>Responsável</th><th>Etapa</th><th className="number">Parado há</th></tr></thead>
              <tbody>
                {dados.leadsParados.slice(0, 50).map((l) => (
                  <tr key={l.id}>
                    <td><a className="cell-link" href={`#/lead/${l.id}`}>{l.contato}</a></td>
                    <td>{l.dono}</td>
                    <td>{ETAPA[l.stage] ?? l.stage}</td>
                    <td className="number">{l.diasParado} dia{l.diasParado === 1 ? '' : 's'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {dados.leadsParados.length > 50 && <div className="tiny muted" style={{ padding: 12 }}>mais {dados.leadsParados.length - 50} não listados</div>}
        </div>
      )}
    </>
  );
}

export { BarChart3 as IconeMetricas };
