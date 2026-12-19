'use client';

// A aba Pagamentos da equipe.
//
// Ela é `soAdmin` em três camadas, e esta é a mais fraca das três: o item do
// menu só aparece para quem administra, mas quem decide de verdade são
// `lib/telas.ts` (que fecha a rota no servidor) e `visibleState` (que apaga a
// folha do documento). Se esta tela abrisse por engano, ela não teria dado
// nenhum para mostrar.
//
// O que ela mostra, de cima para baixo: o total do mês e o que falta, os
// próximos a receber, e a lista com as duas partes do valor — salário e
// comissão — separadas, porque é a pergunta que quem paga faz.

import {useCallback, useEffect, useState} from 'react';
import {CalendarClock, Check, LoaderCircle, Pencil, Plus, Trash2, Wallet} from 'lucide-react';

type Pessoa = {
  id: string; nome: string; funcao: string; memberId?: string;
  salarioCents: number; diaPagamento: number; pix: string; observacao: string; ativo: boolean;
};
type Pago = {pessoaId: string; mes: string; pagoEm: string; porNome: string; valorCents: number; salarioCents: number; comissaoCents: number};
type Linha = {pessoa: Pessoa; salarioCents: number; comissaoCents: number; totalCents: number; vence: string; pago?: Pago};
type Dados = {
  mes: string; hoje: string; linhas: Linha[];
  resumo: {pessoas: number; totalCents: number; pagoCents: number; aPagarCents: number; pendentes: number};
  proximos: Linha[]; meses: string[];
  lembrete: {ligado: boolean; destinatarios: string[]};
  equipe: {id: string; nome: string}[];
  error?: string;
};

const dinheiro = (c: number) => (Number(c || 0) / 100).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
const dia = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');
const mesPorExtenso = (m: string) => {
  const [a, mm] = m.split('-').map(Number);
  return new Date(Date.UTC(a, mm - 1, 1)).toLocaleDateString('pt-BR', {month: 'long', year: 'numeric', timeZone: 'UTC'});
};

const VAZIA: Pessoa = {id: '', nome: '', funcao: '', memberId: '', salarioCents: 0, diaPagamento: 5, pix: '', observacao: '', ativo: true};

export default function Pagamentos({notify}: {notify: (s: string, erro?: boolean) => void}) {
  const [dados, setDados] = useState<Dados | null>(null);
  const [mes, setMes] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [editando, setEditando] = useState<Pessoa | null>(null);

  const buscar = useCallback(async (qual?: string) => {
    setCarregando(true);
    try {
      const r = await fetch(`/api/pagamentos${qual ? `?mes=${qual}` : ''}`);
      const d = await r.json() as Dados;
      if (!r.ok) throw new Error(d.error || 'Não consegui abrir a folha.');
      setDados(d); setMes(d.mes);
    } catch (e) { notify((e as Error).message, true); }
    finally { setCarregando(false); }
  }, [notify]);

  useEffect(() => { void buscar(); }, [buscar]);

  const mandar = async (corpo: Record<string, unknown>, aviso: string) => {
    setSalvando(true);
    try {
      const r = await fetch('/api/pagamentos', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(corpo),
      });
      const d = await r.json() as {error?: string};
      if (!r.ok) throw new Error(d.error || 'Não consegui salvar.');
      notify(aviso);
      await buscar(mes);
      return true;
    } catch (e) { notify((e as Error).message, true); return false; }
    finally { setSalvando(false); }
  };

  if (carregando && !dados) return <div className="painel-vazio"><LoaderCircle className="spin" size={18} /> Abrindo a folha…</div>;
  if (!dados) return null;

  const r = dados.resumo;

  return <div className="folha">
    {/* ------------------------------------------------------------ topo */}
    <div className="folha-topo">
      <div className="folha-card">
        <span>Folha de {mesPorExtenso(dados.mes)}</span>
        <strong>{dinheiro(r.totalCents)}</strong>
        <small>{r.pessoas} {r.pessoas === 1 ? 'pessoa' : 'pessoas'}</small>
      </div>
      <div className="folha-card">
        <span>Já pago</span>
        <strong className="pago">{dinheiro(r.pagoCents)}</strong>
        <small>{r.pessoas - r.pendentes} de {r.pessoas}</small>
      </div>
      <div className="folha-card">
        <span>Falta pagar</span>
        <strong className={r.aPagarCents ? 'falta' : 'pago'}>{dinheiro(r.aPagarCents)}</strong>
        <small>{r.pendentes} pendente{r.pendentes === 1 ? '' : 's'}</small>
      </div>
      <div className="folha-card proximos">
        <span><CalendarClock size={12} /> Próximos</span>
        {dados.proximos.length
          ? <ul>{dados.proximos.map((l) => <li key={l.pessoa.id}><b>{dia(l.vence)}</b> {l.pessoa.nome} <i>{dinheiro(l.totalCents)}</i></li>)}</ul>
          : <small>Nada a pagar daqui para a frente neste mês.</small>}
      </div>
    </div>

    {/* ------------------------------------------------------- controles */}
    <div className="folha-barra">
      <label className="select-wrap">
        <span className="sr-only">Mês</span>
        <select value={mes} onChange={(e) => { setMes(e.target.value); void buscar(e.target.value); }}>
          {[...new Set([dados.mes, ...dados.meses])].sort().reverse().map((m) => <option key={m} value={m}>{mesPorExtenso(m)}</option>)}
        </select>
      </label>
      <button className="btn primary" onClick={() => setEditando({...VAZIA})}><Plus size={15} />Adicionar pessoa</button>
    </div>

    {/* --------------------------------------------------------- a lista */}
    <div className="table-scroll">
      <table>
        <thead><tr>
          <th>Pessoa</th><th>Função</th><th className="number">Salário</th>
          <th className="number">Comissão</th><th className="number">Total</th>
          <th>Vence</th><th>Pix / forma</th><th>Status</th><th />
        </tr></thead>
        <tbody>
          {dados.linhas.map((l) => <tr key={l.pessoa.id}>
            <td><b>{l.pessoa.nome}</b>{l.pessoa.observacao && <small>{l.pessoa.observacao}</small>}</td>
            <td>{l.pessoa.funcao || '—'}</td>
            <td className="number">{dinheiro(l.salarioCents)}</td>
            <td className="number">{l.pessoa.memberId ? dinheiro(l.comissaoCents) : <span className="tiny muted">sem conta</span>}</td>
            <td className="number"><b>{dinheiro(l.totalCents)}</b></td>
            <td>{dia(l.vence)}</td>
            <td className="folha-pix">{l.pessoa.pix || '—'}</td>
            <td>
              {l.pago
                ? <span className="folha-status pago" title={`Marcado por ${l.pago.porNome} em ${new Date(l.pago.pagoEm).toLocaleString('pt-BR', {timeZone: 'America/Sao_Paulo'})}`}>
                    <Check size={12} />Pago {dia(l.pago.pagoEm.slice(0, 10))}
                  </span>
                : <span className="folha-status pendente">Pendente</span>}
            </td>
            <td className="folha-acoes">
              {l.pago
                ? <button className="text-btn muted" disabled={salvando}
                    onClick={() => void mandar({acao: 'marcar.pendente', pessoaId: l.pessoa.id, mes}, 'Voltou para pendente.')}>Desfazer</button>
                : <button className="btn folha-pagar" disabled={salvando}
                    onClick={() => void mandar({acao: 'marcar.pago', pessoaId: l.pessoa.id, mes}, `${l.pessoa.nome} marcado como pago.`)}>
                    <Check size={13} />Marcar pago
                  </button>}
              <button className="icon-btn" aria-label={`Editar ${l.pessoa.nome}`} onClick={() => setEditando({...l.pessoa})}><Pencil size={15} /></button>
            </td>
          </tr>)}
          {!dados.linhas.length && <tr><td colSpan={9} className="tiny muted">Ninguém na folha ainda. Use "Adicionar pessoa".</td></tr>}
        </tbody>
      </table>
    </div>

    {/* ------------------------------------------------------- lembrete */}
    <div className="folha-lembrete">
      <label className="checkbox-field">
        <input type="checkbox" checked={dados.lembrete.ligado} disabled={salvando}
          onChange={(e) => void mandar({acao: 'lembrete.salvar', ligado: e.target.checked, destinatarios: dados.lembrete.destinatarios},
            e.target.checked ? 'Lembrete ligado.' : 'Lembrete desligado.')} />
        <span>Avisar por e-mail no dia do pagamento, e dois dias antes</span>
      </label>
      <p className="form-help">
        O aviso vai só para quem administra, com o valor e a chave Pix. Sem destinatário escolhido,
        ele vai para os sócios da divisão. Um e-mail por pessoa, por mês.
      </p>
      <label className="form-field">
        <span>Destinatários (separados por vírgula)</span>
        <input defaultValue={dados.lembrete.destinatarios.join(', ')} placeholder="os sócios da divisão"
          onBlur={(e) => {
            const lista = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
            if (lista.join(',') !== dados.lembrete.destinatarios.join(',')) {
              void mandar({acao: 'lembrete.salvar', ligado: dados.lembrete.ligado, destinatarios: lista}, 'Destinatários salvos.');
            }
          }} />
      </label>
    </div>

    {editando && <FormularioPessoa
      pessoa={editando} equipe={dados.equipe} salvando={salvando}
      onFechar={() => setEditando(null)}
      onSalvar={async (p) => {
        const ok = await mandar({acao: 'pessoa.salvar', ...p, id: p.id || undefined}, 'Folha salva.');
        if (ok) setEditando(null);
      }}
      onRemover={async (p) => {
        const ok = await mandar({acao: 'pessoa.remover', id: p.id}, `${p.nome} saiu da folha.`);
        if (ok) setEditando(null);
      }} />}
  </div>;
}

/** O formulário de quem recebe. Salário em reais na tela, centavos no servidor. */
function FormularioPessoa({pessoa, equipe, salvando, onFechar, onSalvar, onRemover}: {
  pessoa: Pessoa;
  equipe: {id: string; nome: string}[];
  salvando: boolean;
  onFechar: () => void;
  onSalvar: (p: Record<string, unknown>) => void;
  onRemover: (p: Pessoa) => void;
}) {
  const [form, setForm] = useState({...pessoa, salarioReais: (pessoa.salarioCents / 100).toFixed(2)});
  const mudar = (campo: string, valor: unknown) => setForm((f) => ({...f, [campo]: valor}));

  return <div className="drawer-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
    <div className="drawer folha-form" role="dialog" aria-modal="true" aria-label="Pessoa na folha">
      <div className="drawer-top"><span><Wallet size={15} />{pessoa.id ? 'EDITAR' : 'ADICIONAR'} NA FOLHA</span></div>
      <form className="drawer-body" onSubmit={(e) => {
        e.preventDefault();
        onSalvar({
          id: form.id, nome: form.nome, funcao: form.funcao, memberId: form.memberId || '',
          salarioCents: Math.round(Number(String(form.salarioReais).replace(',', '.')) * 100) || 0,
          diaPagamento: Number(form.diaPagamento) || 1, pix: form.pix, observacao: form.observacao, ativo: true,
        });
      }}>
        <label className="form-field"><span>Nome</span>
          <input required minLength={2} value={form.nome} onChange={(e) => mudar('nome', e.target.value)} placeholder="Quem recebe" /></label>
        <label className="form-field"><span>Função</span>
          <input value={form.funcao} onChange={(e) => mudar('funcao', e.target.value)} placeholder="Editor, suporte, closer…" /></label>
        <label className="form-field">
          <span>Conta no CRM (para a comissão entrar)</span>
          <div className="select-wrap">
            <select value={form.memberId || ''} onChange={(e) => mudar('memberId', e.target.value)}>
              <option value="">Não usa o CRM</option>
              {equipe.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </div>
        </label>
        <div className="folha-form-linha">
          <label className="form-field"><span>Salário fixo (R$)</span>
            <input inputMode="decimal" value={form.salarioReais} onChange={(e) => mudar('salarioReais', e.target.value)} placeholder="0,00" /></label>
          <label className="form-field"><span>Dia do pagamento</span>
            <input type="number" min={1} max={31} value={form.diaPagamento} onChange={(e) => mudar('diaPagamento', e.target.value)} /></label>
        </div>
        <p className="form-help">Mês que não tem o dia escolhido paga no último dia dele.</p>
        <label className="form-field"><span>Chave Pix ou forma de pagamento</span>
          <input value={form.pix} onChange={(e) => mudar('pix', e.target.value)} placeholder="Chave, conta, o que estiver combinado" /></label>
        <label className="form-field"><span>Observação</span>
          <textarea rows={2} value={form.observacao} onChange={(e) => mudar('observacao', e.target.value)} /></label>

        <div className="drawer-actions">
          <button className="btn primary" type="submit" disabled={salvando}>{salvando ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}Salvar</button>
          <button className="btn" type="button" onClick={onFechar}>Cancelar</button>
          {pessoa.id && <button className="text-btn muted" type="button" disabled={salvando} onClick={() => onRemover(pessoa)}><Trash2 size={13} />Tirar da folha</button>}
        </div>
      </form>
    </div>
  </div>;
}
