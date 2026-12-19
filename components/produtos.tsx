'use client';
// Mapa produto → operação.
//
// Cada produto da Cakto e da TMB aparece aqui com a operação dele. Mudar a
// operação na tela vale mais que o arquivo de classificação: a importação
// respeita a escolha manual e não a desfaz na próxima rodada.
//
// A tela mostra a consequência antes do clique, porque ela existe: produto
// fora das linhas importadas tem as vendas apagadas na próxima sincronização,
// e produto na base de compradores leva o e-mail do comprador para dentro do
// CRM. Esconder isso atrás de um select seria sacanagem com quem decide.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LoaderCircle, Package, Search, TriangleAlert } from 'lucide-react';

type Produto = {
  platform: string; externalId: string; name: string; priceCents: number;
  status: string | null; line: string; inBuyerBase: boolean;
  manual: boolean; classificadoEm: string | null; classificadoPor: string | null;
  vendas: number; vendasPagas: number; ultimaVenda: string | null; brutoCents: number;
};
type Resposta = { produtos: Produto[]; linhas: string[]; importadas: string[]; baseDeCompradores: string[] };

const ROTULO: Record<string, string> = {
  MENTORIA: 'Mentoria', LTA: 'LTA', LTG: 'LTG', RATO_ADS: 'Rato Ads',
  ADS_BORBA: 'Ads Borba', PERSONA_ADS_BORBA: 'Persona (low ticket)',
  OUTROS: 'Fora da operação', A_CLASSIFICAR: 'A classificar',
};
const PLATAFORMA: Record<string, string> = { cakto: 'Cakto', tmb: 'TMB' };

const money = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dia = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

export function MapaDeProdutos({ notify }: { notify: (texto: string, erro?: boolean) => void }) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [plataforma, setPlataforma] = useState('');
  const [linha, setLinha] = useState('');
  const [salvando, setSalvando] = useState('');

  const buscar = useCallback(async () => {
    setErro('');
    try {
      const r = await fetch('/api/produtos', { cache: 'no-store' });
      const d = await r.json() as Resposta & { error?: string };
      if (!r.ok) throw new Error(d.error || 'Não foi possível carregar os produtos.');
      setDados(d);
    } catch (e) { setErro((e as Error).message); }
    finally { setCarregando(false); }
  }, []);

  useEffect(() => { void buscar(); }, [buscar]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados?.produtos ?? []).filter((p) =>
      (!termo || p.name.toLowerCase().includes(termo))
      && (!plataforma || p.platform === plataforma)
      && (!linha || p.line === linha));
  }, [dados, busca, plataforma, linha]);

  const aClassificar = (dados?.produtos ?? []).filter((p) => p.line === 'A_CLASSIFICAR').length;

  async function classificar(p: Produto, line: string, inBuyerBase: boolean) {
    const chave = `${p.platform}:${p.externalId}`;
    if (salvando) return;
    setSalvando(chave);
    try {
      const r = await fetch('/api/produtos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: p.platform, externalId: p.externalId, line, inBuyerBase }),
      });
      const d = await r.json() as { error?: string; vendasAtualizadas?: number; saiDoEscopo?: boolean };
      if (!r.ok) throw new Error(d.error || 'Não foi possível salvar.');
      notify(d.saiDoEscopo && p.vendas
        ? `${p.name} saiu das operações importadas. As ${p.vendas} vendas dele somem na próxima sincronização.`
        : `${p.name} → ${ROTULO[line] ?? line}.`);
      await buscar();
    } catch (e) { notify((e as Error).message, true); }
    finally { setSalvando(''); }
  }

  if (carregando) {
    return <div className="empty"><LoaderCircle className="spin" size={22} /><p>Carregando os produtos…</p></div>;
  }

  return (
    <>
      {erro && <div className="form-error">{erro}</div>}

      {!!aClassificar && (
        <div className="form-error" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <TriangleAlert size={15} />
          {aClassificar} produto(s) novo(s) esperando operação. Enquanto ficarem assim, as vendas deles não entram.
        </div>
      )}

      <div className="filterbar">
        <div className="search-box">
          <Search size={15} />
          <input placeholder="Procurar produto" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <select value={plataforma} onChange={(e) => setPlataforma(e.target.value)}>
          <option value="">Todas as plataformas</option>
          {Object.entries(PLATAFORMA).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        <select value={linha} onChange={(e) => setLinha(e.target.value)}>
          <option value="">Todas as operações</option>
          {(dados?.linhas ?? []).map((l) => <option key={l} value={l}>{ROTULO[l] ?? l}</option>)}
        </select>
        <span className="tiny muted">{lista.length} de {dados?.produtos.length ?? 0}</span>
      </div>

      {!lista.length ? (
        <div className="empty">
          <div className="empty-icon"><Package size={20} /></div>
          <p>Nenhum produto com esses filtros.</p>
        </div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Produto</th><th>Operação</th><th>Base de compradores</th>
                <th className="number">Vendas</th><th className="number">Faturado</th><th>Última</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => {
                const chave = `${p.platform}:${p.externalId}`;
                const importa = (dados?.importadas ?? []).includes(p.line);
                const podeBase = (dados?.baseDeCompradores ?? []).includes(p.line);
                return (
                  <tr key={chave}>
                    <td>
                      <strong>{p.name}</strong>
                      <div className="tiny muted">
                        {PLATAFORMA[p.platform] ?? p.platform} · {money(p.priceCents)}
                        {p.status && p.status !== 'active' ? ' · inativo' : ''}
                        {p.manual ? ` · definido na mão em ${dia(p.classificadoEm)}` : ''}
                      </div>
                    </td>
                    <td>
                      <select
                        value={p.line}
                        disabled={salvando === chave}
                        onChange={(e) => void classificar(p, e.target.value, p.inBuyerBase && (dados?.baseDeCompradores ?? []).includes(e.target.value))}
                      >
                        {(dados?.linhas ?? []).map((l) => <option key={l} value={l}>{ROTULO[l] ?? l}</option>)}
                      </select>
                      <div className="tiny muted">{importa ? 'vendas entram no CRM' : 'fora do que é importado'}</div>
                    </td>
                    <td>
                      <label className="checkbox-field" title={podeBase ? '' : 'Só operações com base própria (LTA, LTG, Rato Ads) entram.'}>
                        <input
                          type="checkbox"
                          style={{ width: 'auto', flex: '0 0 auto', padding: 0, margin: 0 }}
                          checked={p.inBuyerBase}
                          disabled={!podeBase || salvando === chave}
                          onChange={(e) => void classificar(p, p.line, e.target.checked)}
                        />
                        {p.inBuyerBase ? 'entra' : '—'}
                      </label>
                    </td>
                    <td className="number">
                      {p.vendas}
                      {p.vendasPagas !== p.vendas && <div className="tiny muted">{p.vendasPagas} pagas</div>}
                    </td>
                    <td className="number">{money(p.brutoCents)}</td>
                    <td>{dia(p.ultimaVenda)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export { Package };
