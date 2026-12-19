'use client';
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleSlash, LoaderCircle, RefreshCw, XCircle } from 'lucide-react';

type Fonte = {
  id: string; nome: string; tipo: 'api' | 'webhook';
  configurada: boolean; status: 'ok' | 'erro' | 'sem_sinal' | 'nao_configurada';
  ultimoEvento: string | null; ultimoErro: string | null; erroEm: string | null;
  eventos24h: number; recusados24h: number; detalhe: string;
};
type Relay = { configurado: boolean; url: string | null; fila: { total: number; porPlataforma: Record<string, number>; maisAntigo: string | null } | null };
type Dados = {
  fontes: Fonte[];
  relay: Relay;
  vendas: { platform: string; ultima: string | null; visto_em: string | null; total: number }[];
  publico: { webhookBase: string | null };
  alertas: string[];
};

const quando = (v: string | null) =>
  v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) : '—';

const faz = (v: string | null) => {
  if (!v) return '';
  const h = Math.floor((Date.now() - new Date(v).getTime()) / 3_600_000);
  if (h < 1) return 'há menos de 1h';
  if (h < 48) return `há ${h}h`;
  return `há ${Math.floor(h / 24)} dias`;
};

const SELO: Record<Fonte['status'], { texto: string; cor: string; Icone: typeof CheckCircle2 }> = {
  ok: { texto: 'ok', cor: 'green', Icone: CheckCircle2 },
  erro: { texto: 'erro', cor: 'red', Icone: XCircle },
  sem_sinal: { texto: 'sem sinal', cor: 'orange', Icone: AlertTriangle },
  nao_configurada: { texto: 'não configurada', cor: '', Icone: CircleSlash },
};

async function buscar(): Promise<{ dados: Dados | null; erro: string }> {
  try {
    const r = await fetch('/api/fontes', { cache: 'no-store' });
    const d = await r.json() as Dados & { error?: string };
    if (!r.ok) throw new Error(d.error || 'Não foi possível carregar.');
    return { dados: d, erro: '' };
  } catch (e) { return { dados: null, erro: (e as Error).message }; }
}

/** Painel de saúde das integrações: o que está recebendo e o que silenciou. */
export default function Fontes() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const [recarregando, setRecarregando] = useState(false);

  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      const r = await buscar();
      if (!vivo) return;
      if (r.erro) setErro(r.erro); else { setD(r.dados); setErro(''); }
    };
    void carregar();
    // Enquanto a aba está aberta, atualiza sozinho.
    const t = setInterval(() => { if (document.visibilityState === 'visible') void carregar(); }, 60_000);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  async function recarregar() {
    setRecarregando(true);
    const r = await buscar();
    if (r.erro) setErro(r.erro); else { setD(r.dados); setErro(''); }
    setRecarregando(false);
  }

  if (erro) return <div className="form-error">{erro}</div>;
  if (!d) return <div className="empty"><LoaderCircle className="spin" size={20} /><p>Carregando integrações…</p></div>;

  return (
    <div className="panel">
      <div className="panel-heading">
        <h3>Fontes de dado</h3>
        <button className="text-btn" onClick={() => void recarregar()}>
          {recarregando ? <LoaderCircle className="spin" size={13} /> : <RefreshCw size={13} />} Atualizar
        </button>
      </div>

      {!!d.alertas.length && (
        <div className="note-box">
          <AlertTriangle size={14} /> <strong>Sem sinal há mais de 24h:</strong> {d.alertas.join(', ')}.
          Confira se o endereço do webhook ainda está no ar e cadastrado na plataforma.
        </div>
      )}

      <div className="integration-grid">
        {d.fontes.map((f) => {
          const s = SELO[f.status];
          return (
            <article className="integration-card" key={f.id}>
              <div className="integration-top">
                <strong>{f.nome}</strong>
                <span className={`badge ${s.cor}`}><s.Icone size={12} /> {s.texto}</span>
              </div>
              <div className="team-numbers">
                <span>Último evento: <strong>{quando(f.ultimoEvento)}</strong> {faz(f.ultimoEvento)}</span>
                {f.tipo === 'webhook' && <span>Nas últimas 24h: <strong>{f.eventos24h}</strong></span>}
                {f.recusados24h > 0 && <span className="red-text">Recusados: <strong>{f.recusados24h}</strong></span>}
              </div>
              <p className="tiny muted">{f.detalhe}</p>
              {f.ultimoErro && (
                <div className="note-box">
                  <strong>Último erro</strong> ({quando(f.erroEm)}): {f.ultimoErro}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {d.relay.configurado && (
        <div className="drawer-section">
          <h4>Relay na Vercel</h4>
          <div className="metrics-grid">
            <article className="metric">
              <div className="metric-top"><span>Eventos aguardando</span></div>
              <div className="metric-value">{d.relay.fila?.total ?? '—'}</div>
              <div className="metric-foot">
                <span>{d.relay.fila?.maisAntigo ? `mais antigo: ${quando(d.relay.fila.maisAntigo)}` : 'fila vazia'}</span>
              </div>
            </article>
            <article className="metric">
              <div className="metric-top"><span>Última busca</span></div>
              <div className="metric-value" style={{ fontSize: '1.1rem' }}>
                {quando(d.fontes.find((f) => f.id === 'relay')?.ultimoEvento ?? null)}
              </div>
              <div className="metric-foot"><span>o CRM busca a cada minuto</span></div>
            </article>
          </div>
          <p className="tiny muted">
            Enquanto este computador estiver desligado, as plataformas continuam entregando no relay.
            O que não for confirmado fica guardado por 30 dias.
          </p>
          {d.relay.fila === null && (
            <div className="note-box">
              <AlertTriangle size={14} /> Não consegui falar com o relay agora. Confira RELAY_URL e RELAY_TOKEN no .dev.vars.
            </div>
          )}
        </div>
      )}

      <div className="drawer-section">
        <h4>Última venda registrada por plataforma</h4>
        <p className="tiny muted">
          A TMB não reenvia webhook que falhou. Se a data aqui ficar velha, importe a planilha da Central de Vendas.
        </p>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Plataforma</th><th>Venda mais recente</th><th>Última sincronização</th><th className="number">Vendas no CRM</th></tr></thead>
            <tbody>
              {d.vendas.map((v) => (
                <tr key={v.platform}>
                  <td>{v.platform}</td>
                  <td>{quando(v.ultima)} <span className="tiny muted">{faz(v.ultima)}</span></td>
                  <td>{quando(v.visto_em)}</td>
                  <td className="number">{v.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {d.publico.webhookBase && (
        <div className="note-box">
          <strong>Endereço público dos webhooks:</strong> {d.publico.webhookBase}/api/webhooks/&lt;plataforma&gt;
        </div>
      )}
    </div>
  );
}
