'use client';

// Registrar na mão uma venda que nenhuma plataforma rastreou — um Pix na
// conta, por exemplo.
//
// Fica na tela Leads porque é de lá que se olha quem comprou. A venda entra na
// mesma tabela das importadas, então conta no faturamento do dia, em
// Compradores e nas métricas; o servidor é quem decide quem pode lançar (dono
// e closer) e quem avisa sobre venda parecida.

import {useState} from 'react';
import {AlertTriangle, LoaderCircle, Plus} from 'lucide-react';
import {Modal} from './modal';
import type {Member, State} from '@/lib/crm';

const PRODUTOS = ['Mentoria AdsBorba', 'Low Ticket Global'];
const PLATAFORMAS = ['TMB', 'Cakto', 'Pix', 'Outro'];

const hoje = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

type Props = {
  state: State;
  closers: Member[];
  podeLancar: boolean;
  onPronto: () => void;
  notify: (texto: string, erro?: boolean) => void;
};

export function BotaoVendaManual({state, closers, podeLancar, onPronto, notify}: Props) {
  const [aberto, setAberto] = useState(false);
  if (!podeLancar) return null;
  return <>
    <button className="btn" onClick={() => setAberto(true)}><Plus size={15} />Adicionar venda</button>
    {aberto && <ModalVendaManual state={state} closers={closers} onFechar={() => setAberto(false)} onPronto={onPronto} notify={notify} />}
  </>;
}

function ModalVendaManual({state, closers, onFechar, onPronto, notify}: Omit<Props, 'podeLancar'> & {onFechar: () => void}) {
  const [f, setF] = useState({
    dealId: '', nome: '', email: '', telefone: '',
    produto: PRODUTOS[0], valor: '', plataforma: 'Pix', data: hoje(),
    closerId: closers[0]?.id ?? '',
  });
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);
  const set = (k: string, v: string) => {setF(x => ({...x, [k]: v})); setErro(''); setAviso('');};

  // Escolher um lead existente preenche o contato: é o caminho normal, e evita
  // criar um comprador novo para quem já está no CRM.
  function escolherLead(id: string) {
    const d = state.deals.find(x => x.id === id);
    const c = d && state.contacts.find(x => x.id === d.contactId);
    setF(x => ({...x, dealId: id, ...(c ? {nome: c.name, email: c.email || '', telefone: c.phone || ''} : {})}));
    setErro(''); setAviso('');
  }

  async function enviar(confirmado: boolean) {
    setSalvando(true); setErro('');
    try {
      const r = await fetch('/api/vendas/manual', {
        method: 'POST', credentials: 'same-origin',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({
          dealId: f.dealId || undefined, nome: f.nome, email: f.email, telefone: f.telefone,
          produto: f.produto, plataforma: f.plataforma, data: f.data, closerId: f.closerId,
          valorLiquidoCents: Math.round(Number(String(f.valor).replace(',', '.')) * 100),
          confirmado,
        }),
      });
      const j = await r.json() as {error?: string; aviso?: string; duplicada?: boolean};
      // 409 com `duplicada` não é erro: é a pergunta "tem certeza?".
      if (j.duplicada) {setAviso(j.aviso || 'Já existe venda parecida.'); return;}
      if (!r.ok) throw new Error(j.error || 'Não foi possível registrar.');
      notify('Venda registrada.');
      onPronto(); onFechar();
    } catch (e) {setErro((e as Error).message);}
    finally {setSalvando(false);}
  }

  const leads = state.deals.filter(d => !d.deletedAt).slice(0, 300);

  return <Modal titulo="Adicionar venda" onFechar={onFechar}
    onSubmit={e => {e.preventDefault(); void enviar(!!aviso);}}
    rodape={<>
      <button type="button" className="btn" onClick={onFechar}>Cancelar</button>
      <button type="submit" className="btn primary" disabled={salvando}>
        {salvando ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}
        {aviso ? 'Registrar assim mesmo' : 'Registrar venda'}
      </button>
    </>}>
          <p className="form-help">Para venda que não foi rastreada pela TMB nem pela Cakto. Ela conta no faturamento como qualquer outra.</p>
          <div className="form-grid">
            <label className="form-field full"><span>Lead (opcional)</span>
              <div className="select-wrap">
                <select value={f.dealId} onChange={e => escolherLead(e.target.value)}>
                  <option value="">Não vincular a um lead</option>
                  {leads.map(d => {
                    const c = state.contacts.find(x => x.id === d.contactId);
                    return <option key={d.id} value={d.id}>{c?.name || 'Sem nome'}{d.product ? ` · ${d.product}` : ''}</option>;
                  })}
                </select>
              </div>
              <small>Vinculado, a venda aparece na ficha do lead. Sem vínculo, ela fica em Vendas e Compradores.</small>
            </label>
            <label className="form-field full"><span>Quem comprou</span>
              <input value={f.nome} onChange={e => set('nome', e.target.value)} required placeholder="Nome de quem pagou" />
            </label>
            <label className="form-field"><span>E-mail</span>
              <input type="email" value={f.email} onChange={e => set('email', e.target.value)} placeholder="para achar o comprador" />
            </label>
            <label className="form-field"><span>Telefone</span>
              <input type="tel" value={f.telefone} onChange={e => set('telefone', e.target.value)} placeholder="(11) 99999-9999" />
            </label>
            <label className="form-field"><span>Produto</span>
              <div className="select-wrap"><select value={f.produto} onChange={e => set('produto', e.target.value)}>{PRODUTOS.map(x => <option key={x}>{x}</option>)}</select></div>
            </label>
            <label className="form-field"><span>Valor líquido</span>
              <input type="number" min="0" step="0.01" value={f.valor} onChange={e => set('valor', e.target.value)} required placeholder="0,00" />
              <small>O que caiu na conta, depois das taxas.</small>
            </label>
            <label className="form-field"><span>Plataforma</span>
              <div className="select-wrap"><select value={f.plataforma} onChange={e => set('plataforma', e.target.value)}>{PLATAFORMAS.map(x => <option key={x}>{x}</option>)}</select></div>
            </label>
            <label className="form-field"><span>Data da venda</span>
              <input type="date" value={f.data} max={hoje()} onChange={e => set('data', e.target.value)} required />
            </label>
            <label className="form-field full"><span>Closer</span>
              <div className="select-wrap"><select value={f.closerId} onChange={e => set('closerId', e.target.value)} required>
                <option value="">Escolha quem fechou</option>
                {closers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select></div>
            </label>
          </div>
          {aviso && <div className="form-error" role="alert" style={{display: 'flex', gap: 9, alignItems: 'flex-start'}}>
            <AlertTriangle size={16} style={{flexShrink: 0, marginTop: 1}} />
            <span>{aviso} Confira antes de continuar — clicar em Registrar de novo lança assim mesmo.</span>
          </div>}
          {erro && <p className="form-error" role="alert">{erro}</p>}
  </Modal>;
}
