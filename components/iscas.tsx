'use client';

// A aba Iscas. Três telas, uma por vez.
//
// A regra de desenho aqui é uma só: cada tela faz UMA pergunta e mostra o
// mínimo para respondê-la. Filtro, período e comparativo ficam atrás de "ver
// mais", porque quem abre esta aba quer saber qual post vendeu — e não
// configurar um relatório.
//
//   1. os dois ícones  — de qual plataforma você quer falar?
//   2. os cartões      — qual isca vendeu mais?
//   3. a lista         — quem veio desta isca, e quem fechou?
//
// Os ícones são os traços genéricos do lucide (uma câmera, um play): eles
// identificam a plataforma sem reproduzir a marca.

import {useMemo, useState} from 'react';
import {ArrowLeft, Camera, Check, ChevronDown, ExternalLink, MonitorPlay, PauseCircle, Pencil, PlayCircle, Plus, SlidersHorizontal} from 'lucide-react';

import {COMO_EXPLICA, PLATAFORMAS, grupoDa, numerosPorIsca, type Isca, type NumerosDaIsca, type PlataformaDaIsca} from '@/lib/iscas';
import type {Deal, State} from '@/lib/crm';

/* ICONES GENERICOS, de proposito.
   Uma camera para o Instagram e uma tela com play para o YouTube: identificam
   a plataforma sem reproduzir marca registrada. Sao os tracos do lucide, os
   mesmos do resto do CRM — e esta versao do pacote nem traz os logos das
   plataformas. */
const IconeInstagram = Camera;
const IconeYoutube = MonitorPlay;

const dinheiro = (c: number) => (Number(c || 0) / 100).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'America/Sao_Paulo'});

type Grupo = 'instagram' | 'youtube';

export default function Iscas({state, project, abrirLead, salvar, busy}: {
  state: State;
  /** A operação ativa na barra lateral. Vazio quer dizer "todas". */
  project: string;
  abrirLead: (id: string) => void;
  salvar: (payload: Record<string, unknown>) => Promise<unknown>;
  busy: boolean;
}) {
  const [grupo, setGrupo] = useState<Grupo | null>(null);
  const [iscaAberta, setIscaAberta] = useState<string | null>(null);
  const [editando, setEditando] = useState<Partial<Isca> | null>(null);
  const [verMais, setVerMais] = useState(false);
  const [ordem, setOrdem] = useState<'faturamento' | 'fecharam' | 'taxa' | 'data'>('faturamento');

  /* A aba segue a operação escolhida na lateral. Sem isto, quem tem mais de
     uma operação veria as iscas de todas somadas na mesma tela, e cadastraria
     a isca nova na primeira operação da lista em vez da que está olhando. */
  const {linhas, semIsca} = useMemo(() => numerosPorIsca({state, project: project || undefined}), [state, project]);

  const porGrupo = (g: Grupo) => linhas.filter((l) => grupoDa(l.isca.plataforma) === g);
  const soma = (g: Grupo, campo: 'fecharam' | 'faturamentoCents') =>
    porGrupo(g).reduce((n, l) => n + l[campo], 0);

  // ----------------------------------------------------------- 3. a lista
  if (iscaAberta) {
    const linha = linhas.find((l) => l.isca.id === iscaAberta);
    if (!linha) { setIscaAberta(null); return null; }
    const doLead = state.deals.filter((d) => !d.deletedAt && d.isca?.iscaId === iscaAberta);
    return <div className="iscas">
      <button className="text-btn iscas-voltar" onClick={() => setIscaAberta(null)}><ArrowLeft size={15} />Voltar para as iscas</button>
      <div className="isca-cabeca">
        <div>
          <h3>{linha.isca.titulo}{!linha.isca.ativa && <span className="isca-pausada">Pausada</span>}</h3>
          <small>{PLATAFORMAS.find((p) => p.id === linha.isca.plataforma)?.nome} · {dataCurta(linha.isca.data)}</small>
        </div>
        <div className="isca-cabeca-acoes">
          {linha.isca.link && <a className="btn" href={linha.isca.link} target="_blank" rel="noreferrer"><ExternalLink size={14} />Ver o post</a>}
          <button className="btn" onClick={() => setEditando(linha.isca)}><Pencil size={14} />Editar</button>
          {/* PAUSAR, e nunca apagar. Lead já atribuído aponta para esta isca, e
              apagá-la apagaria de onde ele veio. Pausada, ela sai do seletor do
              cadastro e para de atribuir sozinha, mas o histórico fica. */}
          <button className="btn" disabled={busy}
            onClick={() => void salvar({...linha.isca, ativa: !linha.isca.ativa})}>
            {linha.isca.ativa ? <><PauseCircle size={14} />Pausar</> : <><PlayCircle size={14} />Reativar</>}
          </button>
        </div>
      </div>
      <div className="isca-numeros grandes">
        <div><b>{linha.responderam}</b><span>responderam</span></div>
        <div><b className="verde">{linha.fecharam}</b><span>fecharam</span></div>
        <div><b>{dinheiro(linha.faturamentoCents)}</b><span>faturamento</span></div>
      </div>
      <div className="isca-pessoas">
        {doLead.map((d) => <button key={d.id} className="isca-pessoa" onClick={() => abrirLead(d.id)}>
          <span className="isca-pessoa-nome">{state.contacts.find((c) => c.id === d.contactId)?.name ?? 'Sem nome'}</span>
          <span className="isca-pessoa-etapa">{etapaNome(d)}</span>
          {d.stage === 'won' && <span className="selo-fechou"><Check size={11} />Fechou</span>}
          {d.isca && <span className="isca-como" title={COMO_EXPLICA[d.isca.como]}>{d.isca.como}</span>}
        </button>)}
        {!doLead.length && <p className="tiny muted">Ninguém atribuído a esta isca ainda.</p>}
      </div>
      {editando && <FormularioIsca isca={editando} busy={busy}
        onFechar={() => setEditando(null)}
        onSalvar={async (dados) => { await salvar({project: project || undefined, ...dados}); setEditando(null); }} />}
    </div>;
  }

  // --------------------------------------------------------- 2. os cartões
  if (grupo) {
    const minhas = [...porGrupo(grupo)].sort((a, b) =>
      ordem === 'data' ? b.isca.data.localeCompare(a.isca.data)
        : ordem === 'taxa' ? b.taxaFechamento - a.taxaFechamento
          : ordem === 'fecharam' ? b.fecharam - a.fecharam
            : b.faturamentoCents - a.faturamentoCents);
    const melhor = Math.max(1, ...minhas.map((l) => l.faturamentoCents));
    return <div className="iscas">
      <button className="text-btn iscas-voltar" onClick={() => setGrupo(null)}><ArrowLeft size={15} />Voltar</button>
      <div className="iscas-barra">
        <h3>{grupo === 'instagram' ? 'Instagram' : 'YouTube'}</h3>
        <button className="btn primary iscas-nova" onClick={() => setEditando({plataforma: grupo === 'youtube' ? 'youtube' : 'instagram-story'})}>
          <Plus size={16} />Nova isca
        </button>
      </div>

      <div className="iscas-cartoes">
        {minhas.map((l) => <button key={l.isca.id} className="isca-cartao" onClick={() => setIscaAberta(l.isca.id)}>
          <div className="isca-cartao-topo">
            {l.isca.link
              ? <img src={l.isca.link} alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
              : <div className="isca-sem-print">{grupo === 'youtube' ? <IconeYoutube size={22} /> : <IconeInstagram size={22} />}</div>}
            <div>
              <strong>{l.isca.titulo}{!l.isca.ativa && <span className="isca-pausada">Pausada</span>}</strong>
              <small>{dataCurta(l.isca.data)}{l.isca.palavraChave ? ` · palavra "${l.isca.palavraChave}"` : ''}</small>
            </div>
          </div>
          <div className="isca-numeros">
            <div><b>{l.responderam}</b><span>responderam</span></div>
            <div><b className="verde">{l.fecharam}</b><span>fecharam</span></div>
            <div><b>{dinheiro(l.faturamentoCents)}</b><span>faturamento</span></div>
          </div>
          <div className="isca-barra" title={`${l.taxaFechamento}% de quem respondeu fechou`}>
            <i style={{width: `${Math.min(100, Math.round((l.faturamentoCents / melhor) * 100))}%`}} />
            <span>{l.taxaFechamento}% viraram venda</span>
          </div>
        </button>)}
        {!minhas.length && <p className="tiny muted">Nenhuma isca cadastrada aqui ainda. Use "Nova isca".</p>}
      </div>

      {/* Comparativo e ordenação ficam escondidos: a tela principal responde
          "qual vendeu mais" sem que ninguém precise configurar nada. */}
      <button className="text-btn iscas-vermais" onClick={() => setVerMais(!verMais)}>
        <SlidersHorizontal size={14} />Ver mais <ChevronDown size={13} className={verMais ? 'girado' : ''} />
      </button>
      {verMais && <div className="iscas-avancado">
        <label className="form-field"><span>Ordenar por</span>
          <div className="select-wrap">
            <select value={ordem} onChange={(e) => setOrdem(e.target.value as typeof ordem)}>
              <option value="faturamento">Faturamento</option>
              <option value="fecharam">Quantos fecharam</option>
              <option value="taxa">Taxa de fechamento</option>
              <option value="data">Mais recente</option>
            </select>
          </div>
        </label>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Isca</th><th className="number">Respond.</th><th className="number">Calls</th><th className="number">No-show</th><th className="number">Fecharam</th><th className="number">Faturamento</th><th className="number">Taxa</th></tr></thead>
            <tbody>{minhas.map((l) => <tr key={l.isca.id}>
              <td><b>{l.isca.titulo}</b></td>
              <td className="number">{l.responderam}</td><td className="number">{l.callsMarcadas}</td>
              <td className="number">{l.noShow}</td><td className="number">{l.fecharam}</td>
              <td className="number">{dinheiro(l.faturamentoCents)}</td><td className="number">{l.taxaFechamento}%</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>}

      {editando && <FormularioIsca isca={editando} busy={busy}
        onFechar={() => setEditando(null)}
        onSalvar={async (dados) => { await salvar({project: project || undefined, ...dados}); setEditando(null); }} />}
    </div>;
  }

  // ---------------------------------------------------------- 1. os ícones
  return <div className="iscas">
    <div className="iscas-portas">
      {([['instagram', 'Instagram', <IconeInstagram key="i" size={54} />], ['youtube', 'YouTube', <IconeYoutube key="y" size={54} />]] as const).map(([g, nome, icone]) =>
        <button key={g} className={`iscas-porta ${g}`} onClick={() => setGrupo(g as Grupo)}>
          {icone}
          <strong>{nome}</strong>
          <span>{porGrupo(g as Grupo).length} isca{porGrupo(g as Grupo).length === 1 ? '' : 's'}</span>
          <span className="iscas-porta-vendas">{soma(g as Grupo, 'fecharam')} venda{soma(g as Grupo, 'fecharam') === 1 ? '' : 's'} · {dinheiro(soma(g as Grupo, 'faturamentoCents'))}</span>
        </button>)}
    </div>

    {/* A linha que faz alguém ir atribuir. Sem ela, a soma das iscas não bate
        com o total de leads e ninguém confia em número nenhum. */}
    {semIsca.leads > 0 && <div className="iscas-sem">
      <b>{semIsca.leads} lead{semIsca.leads === 1 ? '' : 's'} sem isca identificada</b>
      <span>Vieram de story ou do Instagram e ninguém disse de qual post. Abra o lead e escolha a isca no cadastro.</span>
      <i>{semIsca.fecharam} fechou · {dinheiro(semIsca.faturamentoCents)}</i>
    </div>}
  </div>;

  function etapaNome(d: Deal) {
    const nomes: Record<string, string> = {
      conversation: 'Em conversa', booking: 'Marcando call', scheduled: 'Call agendada',
      noShow: 'No-show', callDone: 'Call feita', followup: 'Follow-up', won: 'Venda ganha', lost: 'Venda perdida',
    };
    return nomes[d.stage] ?? d.stage;
  }
}

/** O cadastro da isca. Curto de propósito: título e data bastam para começar. */
function FormularioIsca({isca, busy, onFechar, onSalvar}: {
  isca: Partial<Isca>;
  busy: boolean;
  onFechar: () => void;
  onSalvar: (dados: Record<string, unknown>) => void;
}) {
  const [form, setForm] = useState({
    id: isca.id ?? '', plataforma: (isca.plataforma ?? 'instagram-story') as PlataformaDaIsca,
    titulo: isca.titulo ?? '', data: (isca.data ?? new Date().toISOString()).slice(0, 10),
    link: isca.link ?? '', palavraChave: isca.palavraChave ?? '', ref: isca.ref ?? '', storyId: isca.storyId ?? '',
  });
  const mudar = (c: string, v: unknown) => setForm((f) => ({...f, [c]: v}));

  return <div className="drawer-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
    <div className="drawer" role="dialog" aria-modal="true" aria-label="Nova isca">
      <div className="drawer-top"><span>{isca.id ? 'EDITAR ISCA' : 'NOVA ISCA'}</span></div>
      <form className="drawer-body" onSubmit={(e) => {
        e.preventDefault();
        onSalvar({...form, data: `${form.data}T12:00:00.000Z`, id: form.id || undefined});
      }}>
        <label className="form-field"><span>O que foi postado</span>
          <input required minLength={2} value={form.titulo} onChange={(e) => mudar('titulo', e.target.value)}
            placeholder="Story do PDF de tráfego" /></label>
        <label className="form-field"><span>Onde</span>
          <div className="select-wrap">
            <select value={form.plataforma} onChange={(e) => mudar('plataforma', e.target.value)}>
              {PLATAFORMAS.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </div>
        </label>
        <label className="form-field"><span>Data</span>
          <input type="date" value={form.data} onChange={(e) => mudar('data', e.target.value)} /></label>
        <label className="form-field"><span>Link do post ou do print</span>
          <input value={form.link} onChange={(e) => mudar('link', e.target.value)} placeholder="https://..." /></label>
        <label className="form-field"><span>Palavra-chave da resposta</span>
          <input value={form.palavraChave} onChange={(e) => mudar('palavraChave', e.target.value)} placeholder="PDF" /></label>
        <p className="form-help">Quem responder com essa palavra entra nesta isca sozinho. Sem acento e sem caixa: "PDF" e "pdf" são a mesma coisa.</p>
        <label className="form-field"><span>Link rastreável (ref)</span>
          <input value={form.ref} onChange={(e) => mudar('ref', e.target.value)} placeholder="pdf-dez" /></label>
        <p className="form-help">Use em <code>ig.me/m/seu_perfil?ref=pdf-dez</code>. Quem chegar por ele entra nesta isca.</p>
        <label className="form-field"><span>Id da story na Meta</span>
          <input value={form.storyId} onChange={(e) => mudar('storyId', e.target.value)} placeholder="deixe vazio até a API ligar" /></label>
        <div className="drawer-actions">
          <button className="btn primary" type="submit" disabled={busy}><Check size={15} />Salvar isca</button>
          <button className="btn" type="button" onClick={onFechar}>Cancelar</button>
        </div>
      </form>
    </div>
  </div>;
}
