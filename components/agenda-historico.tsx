'use client';

// O que mudou na agenda, e o caminho de volta.
//
// O toast que aparece logo depois do clique já traz um "Desfazer", mas ele
// vive segundos: quem fecha a aba, quem só percebe no dia seguinte que a
// terça-feira inteira sumiu, ou o closer que chega e vê que alguém mexeu na
// agenda dele não têm a quem recorrer.
//
// Aqui ficam as últimas trinta mudanças, com quem fez, em qual agenda e até
// onde foi. Só a mais recente de cada dia pode ser desfeita: repor um retrato
// velho por cima de uma mudança mais nova apagaria essa mudança sem avisar, e
// o servidor recusa. O caminho, então, é da mais nova para a mais antiga.

import {useCallback, useEffect, useState} from 'react';
import {History, RotateCcw, X} from 'lucide-react';

export type LinhaHistorico = {
  id: string;
  memberId: string;
  membroNome: string;
  atorNome: string;
  acao: string;
  resumo: string;
  criadoEm: string;
  desfeitoEm: string | null;
  podeDesfazer: boolean;
};

/** "hoje 14:32", "ontem 09:10", "22/11 16:45" — em Brasília. */
function quando(iso: string, hoje: string) {
  const d = new Date(Date.parse(iso) - 3 * 3_600_000);
  const dia = d.toISOString().slice(0, 10);
  const hora = d.toISOString().slice(11, 16);
  const ontem = new Date(Date.parse(`${hoje}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  if (dia === hoje) return `hoje ${hora}`;
  if (dia === ontem) return `ontem ${hora}`;
  return `${dia.slice(8)}/${dia.slice(5, 7)} ${hora}`;
}

export function HistoricoDaAgenda({hoje, mandar, aoDesfazer, onFechar, notificar}: {
  hoje: string;
  mandar: (corpo: Record<string, unknown>) => Promise<unknown>;
  aoDesfazer: () => void | Promise<void>;
  onFechar: () => void;
  notificar: (texto: string, erro?: boolean) => void;
}) {
  const [linhas, setLinhas] = useState<LinhaHistorico[] | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState('');

  const buscar = useCallback(async () => {
    try {
      const r = await mandar({acao: 'historico.listar'}) as {linhas: LinhaHistorico[]};
      setLinhas(r.linhas ?? []);
      setErro('');
    } catch (e) {
      setErro((e as Error).message);
      setLinhas([]);
    }
  }, [mandar]);

  useEffect(() => {void buscar();}, [buscar]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {if (e.key === 'Escape') {e.stopPropagation(); onFechar();}};
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onFechar]);

  const desfazer = async (l: LinhaHistorico) => {
    setOcupado(l.id);
    try {
      await mandar({acao: 'historico.desfazer', id: l.id});
      notificar(`Desfeito: ${l.resumo.toLowerCase()} na agenda de ${l.membroNome}.`);
      await aoDesfazer();
      await buscar();
    } catch (e) {
      notificar((e as Error).message, true);
    } finally {
      setOcupado('');
    }
  };

  return <>
    <button className="cal-hist-fundo" aria-label="Fechar o histórico" onClick={onFechar} />
    <aside className="cal-hist" role="dialog" aria-label="Histórico da agenda">
      <header>
        <span><History size={16} />Histórico da agenda</span>
        <button className="icon-btn" aria-label="Fechar" onClick={onFechar}><X size={18} /></button>
      </header>
      <p className="cal-hist-nota">
        As últimas mudanças de disponibilidade. Dá para desfazer a mais recente de cada dia —
        as anteriores voltam a ficar disponíveis conforme você desfaz as de cima.
      </p>
      <div className="cal-hist-lista">
        {/* Classe própria para "ainda buscando": com a mesma do vazio, quem
            espera a lista aparecer (o teste, e também o leitor de tela)
            entende "nenhuma mudança" enquanto a resposta está a caminho. */}
        {linhas === null && <p className="cal-hist-carregando" role="status">Buscando…</p>}
        {linhas?.length === 0 && !erro && <p className="cal-hist-vazio">Nenhuma mudança registrada ainda.</p>}
        {erro && <p className="cal-hist-vazio" role="alert">{erro}</p>}
        {linhas?.map(l => <article key={l.id} className={l.desfeitoEm ? 'desfeita' : ''}>
          <div>
            <b>{l.resumo}</b>
            <small>{l.membroNome} · por {l.atorNome} · {quando(l.criadoEm, hoje)}</small>
          </div>
          {l.desfeitoEm
            ? <span className="cal-hist-selo">desfeita</span>
            : <button type="button" className="btn" disabled={!l.podeDesfazer || !!ocupado}
              title={l.podeDesfazer ? 'Repor como estava antes desta mudança' : 'Há uma mudança mais nova neste mesmo dia'}
              onClick={() => void desfazer(l)}>
              <RotateCcw size={14} />{ocupado === l.id ? 'Desfazendo…' : 'Desfazer'}
            </button>}
        </article>)}
      </div>
    </aside>
  </>;
}
