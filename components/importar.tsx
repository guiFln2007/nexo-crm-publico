'use client';
import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, LoaderCircle, Upload } from 'lucide-react';

type Campo = { id: string; rotulo: string; obrigatorio: boolean };
type Previa = {
  previa: true; cabecalho: string[]; mapa: Record<string, number>; campos: Campo[];
  totalLinhas: number; validas: number; comErro: number;
  erros: { linha: number; erro: string }[];
  porStatus: Record<string, number>; produtos: string[];
  amostra: { pedido: string; produto: string; bruto: number; status: string; pago_em: string | null; comprador: string; email: string | null }[];
};

const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Importação por planilha, para plataforma sem API de leitura. Nada é gravado
 * antes de você conferir a prévia e confirmar o mapeamento das colunas.
 */
export default function Importar({ notify }: { notify: (t: string, erro?: boolean) => void }) {
  const [plataforma, setPlataforma] = useState('zuptos');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [mapa, setMapa] = useState<Record<string, number>>({});
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function enviar(acao: 'previa' | 'confirmar') {
    if (!arquivo || ocupado) return;
    setOcupado(acao); setErro('');
    try {
      const fd = new FormData();
      fd.set('acao', acao); fd.set('plataforma', plataforma); fd.set('arquivo', arquivo);
      // Na confirmação vai o mapeamento que você revisou, não o palpite.
      if (acao === 'confirmar' || Object.keys(mapa).length) fd.set('mapeamento', JSON.stringify(mapa));
      const r = await fetch('/api/importar', { method: 'POST', body: fd });
      const d = await r.json() as Previa & { error?: string; criados?: number; atualizados?: number; forasDeEscopo?: number };
      if (!r.ok) { setErro(d.error || 'Não deu certo.'); if (d.cabecalho) { setPrevia(d as Previa); setMapa(d.mapa || {}); } return; }
      if (acao === 'previa') { setPrevia(d); setMapa(d.mapa); }
      else {
        notify(`Importado: ${d.criados} novas, ${d.atualizados} atualizadas, ${d.forasDeEscopo} fora do escopo.`);
        setPrevia(null); setArquivo(null); setMapa({});
        if (input.current) input.current.value = '';
      }
    } catch (e) { setErro((e as Error).message); }
    finally { setOcupado(''); }
  }

  return (
    <div className="panel">
      <div className="panel-heading">
        <h3>Importar planilha</h3>
        <span className="tiny muted">Para plataforma sem API de leitura. A Zuptos é o caso de hoje.</span>
      </div>

      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="imp-plat">Plataforma</label>
          <div className="select-wrap">
            <select id="imp-plat" value={plataforma} onChange={(e) => { setPlataforma(e.target.value); setPrevia(null); }}>
              <option value="zuptos">Zuptos</option>
              <option value="tmb">TMB</option>
              <option value="cakto">Cakto</option>
            </select>
          </div>
        </div>
        <div className="form-field">
          <label htmlFor="imp-arq">Arquivo CSV</label>
          <input id="imp-arq" ref={input} type="file" accept=".csv,text/csv"
            onChange={(e) => { setArquivo(e.target.files?.[0] ?? null); setPrevia(null); setMapa({}); }} />
          <span className="form-help">Até 5 MB. Aceita separador vírgula ou ponto e vírgula.</span>
        </div>
      </div>

      {erro && <div className="form-error">{erro}</div>}

      <div className="inline-actions">
        <button className="btn primary" disabled={!arquivo || !!ocupado} onClick={() => void enviar('previa')}>
          {ocupado === 'previa' ? <LoaderCircle className="spin" size={15} /> : <FileText size={15} />} Ver prévia
        </button>
        {previa && (
          <button className="btn" disabled={!!ocupado || previa.validas === 0} onClick={() => void enviar('confirmar')}>
            {ocupado === 'confirmar' ? <LoaderCircle className="spin" size={15} /> : <Upload size={15} />}
            Gravar {previa.validas} vendas
          </button>
        )}
      </div>

      {previa && (
        <>
          <div className="drawer-section">
            <h4>De qual coluna sai cada campo</h4>
            <p className="tiny muted">O palpite veio do nome do cabeçalho. Corrija o que estiver errado antes de gravar.</p>
            <div className="form-grid">
              {previa.campos.map((c) => (
                <div className="form-field" key={c.id}>
                  <label htmlFor={`map-${c.id}`}>{c.rotulo}{c.obrigatorio && ' *'}</label>
                  <div className="select-wrap">
                    <select id={`map-${c.id}`} value={mapa[c.id] ?? ''}
                      onChange={(e) => setMapa((m) => {
                        const n = { ...m };
                        if (e.target.value === '') delete n[c.id]; else n[c.id] = Number(e.target.value);
                        return n;
                      })}>
                      <option value="">— não importar —</option>
                      {previa.cabecalho.map((h, i) => <option key={i} value={i}>{h || `coluna ${i + 1}`}</option>)}
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="metrics-grid">
            <article className="metric">
              <div className="metric-top"><span>Linhas lidas</span></div>
              <div className="metric-value">{previa.validas}</div>
              <div className="metric-foot"><span>de {previa.totalLinhas} na planilha</span></div>
            </article>
            <article className="metric">
              <div className="metric-top"><span>Com problema</span></div>
              <div className="metric-value">{previa.comErro}</div>
              <div className="metric-foot"><span>serão ignoradas</span></div>
            </article>
            <article className="metric">
              <div className="metric-top"><span>Produtos distintos</span></div>
              <div className="metric-value">{previa.produtos.length}</div>
              <div className="metric-foot"><span>os novos entram como A classificar</span></div>
            </article>
          </div>

          <div className="note-box">
            <strong>Por status:</strong>{' '}
            {Object.entries(previa.porStatus).map(([s, n]) => `${n} ${s}`).join(' · ') || '—'}
          </div>

          {!!previa.erros.length && (
            <div className="note-box">
              <AlertTriangle size={14} /> <strong>Linhas ignoradas:</strong>{' '}
              {previa.erros.map((e) => `linha ${e.linha} (${e.erro})`).join(', ')}
            </div>
          )}

          <div className="drawer-section">
            <h4>Como as primeiras linhas ficariam</h4>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Pedido</th><th>Produto</th><th className="number">Bruto</th><th>Status</th><th>Pago em</th><th>Comprador</th></tr></thead>
                <tbody>
                  {previa.amostra.map((a, i) => (
                    <tr key={i}>
                      <td>{a.pedido}</td><td>{a.produto}</td>
                      <td className="number">{money(a.bruto)}</td>
                      <td><span className="tag">{a.status}</span></td>
                      <td>{a.pago_em ?? '—'}</td>
                      <td className="tiny muted">{a.comprador} {a.email ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="tiny muted">
              <CheckCircle2 size={12} /> Nome e e-mail aparecem mascarados só aqui na conferência; gravam inteiros.
              Reimportar a mesma planilha não duplica: a chave é plataforma + número do pedido.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
