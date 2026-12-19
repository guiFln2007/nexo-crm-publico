'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Download, LoaderCircle, Search, Users } from 'lucide-react';

const money = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const moneyIn = (centavos: number, moeda: string) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: moeda });
const dia = (v: string | null) => (v ? new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'America/Sao_Paulo' }) : '—');

const LINHAS = [
  { id: 'LTA', nome: 'LTA' },
  { id: 'LTG', nome: 'LTG' },
  { id: 'RATO_ADS', nome: 'Rato Ads' },
];
const ROTULO: Record<string, string> = { LTA: 'LTA', LTG: 'LTG', RATO_ADS: 'Rato Ads', MENTORIA: 'Mentoria' };
const STATUS: Record<string, { texto: string; cor: string }> = {
  ativo: { texto: 'Ativo', cor: 'green' },
  reembolsou: { texto: 'Reembolsou', cor: 'orange' },
  chargeback: { texto: 'Chargeback', cor: 'red' },
};

type Comprador = {
  id: string; name: string; email: string | null; phone: string | null; document: string | null;
  first_purchase_at: string | null; last_purchase_at: string | null;
  lifetime_cents: number; purchase_count: number; status: string;
  first_utm_source: string | null; first_utm_campaign: string | null;
  moved_to_pipeline_at: string | null;
  produtos: string[]; linhas: string[]; plataformas: string[];
};

type Resposta = {
  total: number; pagina: number; porPagina: number; compradores: Comprador[]; podeExportar: boolean;
  resumo: {
    porLinha: { line: string; compradores: number; vendas: number; bruto: number }[];
    totais: { compradores: number; ltv: number; reembolsaram: number; chargebacks: number; recorrentes: number } | null;
  };
};

type Props = { projetos: string[]; notify: (texto: string, erro?: boolean) => void; onPipeline: () => void };

export default function Compradores({ projetos, notify, onPipeline }: Props) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [linha, setLinha] = useState('');
  const [plataforma, setPlataforma] = useState('');
  const [comprou, setComprou] = useState('');
  const [naoComprou, setNaoComprou] = useState('');
  const [status, setStatus] = useState('todos');
  const [ordenar, setOrdenar] = useState('ltv');
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState<Comprador | null>(null);
  const [compras, setCompras] = useState<Record<string, unknown>[] | null>(null);
  const [movendo, setMovendo] = useState(false);

  const query = useMemo(() => {
    const q = new URLSearchParams();
    if (busca.trim()) q.set('busca', busca.trim());
    if (linha) q.set('linhas', linha);
    if (plataforma) q.set('plataformas', plataforma);
    if (comprou) q.set('comprou', comprou);
    if (naoComprou) q.set('naoComprou', naoComprou);
    if (status !== 'todos') q.set('status', status);
    q.set('ordenar', ordenar);
    q.set('pagina', String(pagina));
    return q.toString();
  }, [busca, linha, plataforma, comprou, naoComprou, status, ordenar, pagina]);

  const buscar = useCallback(async () => {
    setErro('');
    try {
      const r = await fetch(`/api/compradores?${query}`, { cache: 'no-store' });
      const d = await r.json() as Resposta & { error?: string };
      if (!r.ok) throw new Error(d.error || 'Não foi possível carregar a base.');
      setDados(d);
    } catch (e) { setErro((e as Error).message); }
    finally { setCarregando(false); }
  }, [query]);

  // Debounce na busca por texto. O timeout nunca é zero: com 0 o React trata
  // como atualização sincrona dentro do effect e avisa de render em cascata.
  useEffect(() => { const t = setTimeout(() => { void buscar(); }, busca ? 350 : 1); return () => clearTimeout(t); }, [buscar, busca]);

  /**
   * Trocar filtro volta para a primeira página. Fica aqui, no evento, e não num
   * effect: resetar estado dentro de effect dispara render em cascata.
   */
  const filtrar = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPagina(1); };

  async function abrir(c: Comprador) {
    setAberto(c); setCompras(null);
    const r = await fetch(`/api/compradores?compras=${encodeURIComponent(c.id)}`, { cache: 'no-store' });
    const d = await r.json() as { compras?: Record<string, unknown>[] };
    setCompras(d.compras ?? []);
  }

  async function moverPipeline(c: Comprador, projeto: string) {
    if (movendo) return;
    setMovendo(true);
    try {
      const r = await fetch('/api/compradores', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mover-pipeline', buyerId: c.id, project: projeto }),
      });
      const d = await r.json() as { error?: string };
      if (!r.ok) throw new Error(d.error || 'Não foi possível mover.');
      notify(`${c.name || 'Comprador'} entrou no pipeline de ${projeto}.`);
      setAberto(null);
      await buscar();
      onPipeline();
    } catch (e) { notify((e as Error).message, true); }
    finally { setMovendo(false); }
  }

  const totais = dados?.resumo.totais;
  const paginas = dados ? Math.max(Math.ceil(dados.total / dados.porPagina), 1) : 1;

  if (carregando && !dados) {
    return <div className="empty"><LoaderCircle className="spin" size={22} /><p>Carregando a base de compradores…</p></div>;
  }

  return (
    <>
      {/* O título da página já vem do cabeçalho do CRM; aqui só a ação. */}
      {dados?.podeExportar && (
        <div className="section-toolbar">
          {/* A exportação passa pelo servidor para ficar registrada no log. */}
          <a className="btn" href={`/api/compradores?${query}&formato=csv`}><Download size={15} /> Exportar</a>
        </div>
      )}

      {erro && <div className="form-error">{erro}</div>}

      <div className="metrics-grid">
        <article className="metric">
          <div className="metric-top"><span>Compradores únicos</span></div>
          <div className="metric-value">{totais?.compradores ?? 0}</div>
          <div className="metric-foot"><span>{totais?.recorrentes ?? 0} compraram mais de uma vez</span></div>
        </article>
        <article className="metric">
          <div className="metric-top"><span>LTV da base</span></div>
          <div className="metric-value">{money(totais?.ltv ?? 0)}</div>
          <div className="metric-foot"><span>só venda aprovada</span></div>
        </article>
        {dados?.resumo.porLinha.map((l) => (
          <article className="metric" key={l.line}>
            <div className="metric-top"><span>{ROTULO[l.line] ?? l.line}</span></div>
            <div className="metric-value">{l.compradores}</div>
            <div className="metric-foot"><span>{l.vendas} vendas · {money(l.bruto)}</span></div>
          </article>
        ))}
        <article className="metric">
          <div className="metric-top"><span>Reembolso e chargeback</span></div>
          <div className="metric-value">{(totais?.reembolsaram ?? 0) + (totais?.chargebacks ?? 0)}</div>
          <div className="metric-foot"><span>{totais?.reembolsaram ?? 0} reembolso · {totais?.chargebacks ?? 0} chargeback</span></div>
        </article>
      </div>

      <div className="filterbar">
        <div className="search-box">
          <Search size={15} />
          <input value={busca} onChange={(e) => filtrar(setBusca)(e.target.value)} placeholder="Nome, e-mail, telefone ou documento" aria-label="Buscar comprador" />
        </div>
        <div className="select-wrap">
          <select value={linha} onChange={(e) => filtrar(setLinha)(e.target.value)} aria-label="Linha">
            <option value="">Todas as linhas</option>
            {LINHAS.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
          </select>
        </div>
        <div className="select-wrap">
          <select value={plataforma} onChange={(e) => filtrar(setPlataforma)(e.target.value)} aria-label="Plataforma">
            <option value="">Todas as plataformas</option>
            <option value="cakto">Cakto</option>
            <option value="zuptos">Zuptos</option>
            <option value="tmb">TMB</option>
          </select>
        </div>
        <div className="select-wrap">
          <select value={comprou} onChange={(e) => filtrar(setComprou)(e.target.value)} aria-label="Comprou">
            <option value="">Comprou…</option>
            {LINHAS.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
          </select>
        </div>
        <div className="select-wrap">
          <select value={naoComprou} onChange={(e) => filtrar(setNaoComprou)(e.target.value)} aria-label="E não comprou">
            <option value="">…e não comprou</option>
            {LINHAS.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
          </select>
        </div>
        <div className="select-wrap">
          <select value={status} onChange={(e) => filtrar(setStatus)(e.target.value)} aria-label="Status">
            <option value="todos">Qualquer status</option>
            <option value="ativo">Ativo</option>
            <option value="reembolsou">Reembolsou</option>
            <option value="chargeback">Chargeback</option>
          </select>
        </div>
        <div className="filter-spacer" />
        <div className="select-wrap">
          <select value={ordenar} onChange={(e) => filtrar(setOrdenar)(e.target.value)} aria-label="Ordenar">
            <option value="ltv">Maior LTV</option>
            <option value="ultima">Última compra</option>
            <option value="primeira">Primeira compra</option>
            <option value="nome">Nome</option>
          </select>
        </div>
      </div>

      <div className="panel">
        <div className="panel-heading">
          <h3>{dados?.total ?? 0} {dados?.total === 1 ? 'comprador' : 'compradores'}</h3>
          {comprou && naoComprou && <span className="tag">comprou {ROTULO[comprou]} e não comprou {ROTULO[naoComprou]}</span>}
        </div>

        {!dados?.compradores.length ? (
          <div className="empty">
            <div className="empty-icon"><Users size={20} /></div>
            <p>Nenhum comprador com esses filtros.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Pessoa</th><th>Produtos</th><th>1ª compra</th><th>Última</th>
                  <th className="number">Compras</th><th className="number">LTV</th><th>Status</th><th />
                </tr>
              </thead>
              <tbody>
                {dados.compradores.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <button className="cell-link" onClick={() => void abrir(c)}>
                        <strong>{c.name || 'Sem nome'}</strong>
                      </button>
                      <div className="tiny muted">{c.email || c.phone || '—'}</div>
                    </td>
                    <td>
                      <div className="card-tag-row">
                        {c.linhas.map((l) => <span className="tag" key={l}>{ROTULO[l] ?? l}</span>)}
                      </div>
                      <div className="tiny muted">{c.produtos.slice(0, 2).join(', ')}{c.produtos.length > 2 ? ` +${c.produtos.length - 2}` : ''}</div>
                    </td>
                    <td>{dia(c.first_purchase_at)}</td>
                    <td>{dia(c.last_purchase_at)}</td>
                    <td className="number">{c.purchase_count}</td>
                    <td className="number"><strong>{money(c.lifetime_cents)}</strong></td>
                    <td><span className={`badge ${STATUS[c.status]?.cor ?? ''}`}>{STATUS[c.status]?.texto ?? c.status}</span></td>
                    <td>
                      {c.moved_to_pipeline_at
                        ? <span className="tiny muted">no pipeline</span>
                        : <button className="text-btn" onClick={() => void abrir(c)}>Mover <ArrowRight size={13} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {paginas > 1 && (
          <div className="panel-bottom">
            <button className="btn" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>Anterior</button>
            <span className="tiny muted">página {pagina} de {paginas}</span>
            <button className="btn" disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)}>Próxima</button>
          </div>
        )}
      </div>

      {aberto && (
        <>
          <div className="drawer-overlay" onClick={() => setAberto(null)} />
          <aside className="drawer">
            <div className="drawer-top">
              <div className="drawer-identity">
                <strong>{aberto.name || 'Sem nome'}</strong>
                <span className="tiny muted">{aberto.email || '—'}{aberto.phone ? ` · ${aberto.phone}` : ''}</span>
              </div>
              <button className="icon-btn" onClick={() => setAberto(null)} aria-label="Fechar">×</button>
            </div>

            <div className="drawer-body">
              <div className="drawer-section">
                <div className="metrics-grid">
                  <article className="metric"><div className="metric-top"><span>LTV</span></div><div className="metric-value">{money(aberto.lifetime_cents)}</div></article>
                  <article className="metric"><div className="metric-top"><span>Compras</span></div><div className="metric-value">{aberto.purchase_count}</div></article>
                </div>
              </div>

              <div className="drawer-section">
                <h4>Compras</h4>
                {!compras ? <span className="tiny muted"><LoaderCircle className="spin" size={13} /> carregando…</span> : (
                  <div className="settings-list">
                    {compras.map((s, i) => (
                      <div className="detail-sale" key={`${s.platform}-${s.order_id}-${i}`}>
                        <div>
                          <strong>{String(s.product_name)}</strong>
                          <div className="tiny muted">
                            {String(s.platform)} · {ROTULO[String(s.line)] ?? String(s.line)} · {dia(s.paid_at as string ?? s.created_at as string)}
                            {Number(s.installments) > 1 ? ` · ${s.installments}x` : ''}
                            {s.financing_status ? ` · ${s.financing_status}` : ''}
                          </div>
                        </div>
                        <div className="number">
                          {/* Venda em dolar mostra o que o cliente pagou e, embaixo,
                              o real que entrou nos totais pela PTAX do dia. */}
                          {s.original_currency ? <>
                            <strong>{moneyIn(Number(s.original_gross_cents), String(s.original_currency))}</strong>
                            <div className="tiny muted" title={`PTAX de ${dia(String(s.fx_date))}: ${s.fx_rate}`}>
                              &asymp; {money(Number(s.gross_cents))}
                            </div>
                          </> : <strong>{money(Number(s.gross_cents))}</strong>}
                          <div className="tiny muted">{String(s.status)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!aberto.moved_to_pipeline_at && (
                <div className="drawer-section">
                  <h4>Mover pro pipeline de mentoria</h4>
                  <p className="tiny muted">Cria a oportunidade com o histórico de compras já na nota do card.</p>
                  <div className="inline-actions">
                    {projetos.map((p) => (
                      <button className="btn primary" key={p} disabled={movendo} onClick={() => void moverPipeline(aberto, p)}>
                        {movendo ? <LoaderCircle className="spin" size={15} /> : <ArrowRight size={15} />} {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </>
      )}
    </>
  );
}
