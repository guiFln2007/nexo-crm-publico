'use client';
// Divisão e comissões: quanto fica com quem.
//
// Nasce vazio e continua vazio até o dono preencher. É de propósito: comissão e
// sociedade são decisão dele, e um número chutado aqui viraria extrato errado
// com cara de certo. Quem consome (o extrato, a IA) tem de dizer que falta
// configurar em vez de calcular com palpite.
import { useState } from 'react';
import { Percent, LoaderCircle, Save } from 'lucide-react';
import type { Divisao } from '@/lib/crm';

const DIAS = [
  { n: 0, nome: 'Dom' }, { n: 1, nome: 'Seg' }, { n: 2, nome: 'Ter' }, { n: 3, nome: 'Qua' },
  { n: 4, nome: 'Qui' }, { n: 5, nome: 'Sex' }, { n: 6, nome: 'Sáb' },
];

const texto = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

export function DivisaoEComissoes({ divisao, rodizioLeads, seniores, salvar, busy }: {
  divisao: Divisao;
  rodizioLeads?: { ativo: boolean; minutos: number };
  /** Quem está marcado como sênior na Equipe. A marca é de lá; aqui só se vê. */
  seniores?: { id: string; nome: string }[];
  salvar: (payload: Record<string, unknown>) => Promise<unknown>;
  busy: boolean;
}) {
  const [dono, setDono] = useState(texto(divisao.donoPercent ?? 50));
  const [sdr, setSdr] = useState(texto(divisao.sdrPercent));
  const [closer, setCloser] = useState(texto(divisao.closerPercent));
  const [socios, setSocios] = useState(divisao.socios.map((s) => ({ ...s, percent: texto(s.percent) })));
  const [inicio, setInicio] = useState(divisao.rodizio?.inicio ?? '');
  const [fim, setFim] = useState(divisao.rodizio?.fim ?? '');
  const [dias, setDias] = useState<number[]>(divisao.rodizio?.dias ?? [1, 2, 3, 4, 5]);
  const [giroAtivo, setGiroAtivo] = useState(rodizioLeads?.ativo ?? false);
  const [giroMin, setGiroMin] = useState(String(rodizioLeads?.minutos ?? 15));

  const somaSocios = socios.reduce((n, s) => n + (Number(s.percent) || 0), 0);
  const faltaConfigurar = divisao.sdrPercent === null && divisao.closerPercent === null
    && divisao.socios.every((s) => s.percent === null);

  return (
    <div className="panel">
      <div className="panel-heading">
        <h3>Divisão e comissões</h3>
        <span className="tiny muted">
          {faltaConfigurar
            ? 'Ainda não configurado. Enquanto estiver vazio, nada é calculado e nenhum número é estimado.'
            : `Atualizado em ${divisao.atualizadoEm ? new Date(divisao.atualizadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—'}`}
        </span>
      </div>

      <form
        className="settings-list"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar({
            donoPercent: dono, sdrPercent: sdr, closerPercent: closer,
            socios: socios.map((s) => ({ id: s.id, nome: s.nome, email: s.email, percent: s.percent })),
            rodizioInicio: inicio, rodizioFim: fim, rodizioDias: dias,
            rodizioLeadsAtivo: giroAtivo, rodizioLeadsMinutos: giroMin,
          });
        }}
      >
        <div className="team-card">
          <strong>Como cada venda é repartida</strong>
          <div className="tiny muted" style={{ margin: '6px 0 16px' }}>
            Sobre o caixa da operação de cada venda paga (líquido + a parte dos coprodutores), que é o mesmo
            número do card de caixa da Visão geral. Reembolso e chargeback estornam.
            O dono leva a parte dele de toda venda; do resto saem SDR e closer COMUNS, e o que sobrar é
            dividido igualmente entre os sêniores — participando da venda ou não. Sênior não recebe pelo papel.
          </div>
          <div className="form-grid">
            <label className="form-field">
              <span>Dono (%)</span>
              <input type="number" min="0" max="100" step="0.01" value={dono} onChange={(e) => setDono(e.target.value)} />
              <small>De toda venda, antes de tudo.</small>
            </label>
            <label className="form-field">
              <span>SDR comum (%)</span>
              <input type="number" min="0" max="100" step="0.01" placeholder="vazio" value={sdr} onChange={(e) => setSdr(e.target.value)} />
              <small>Quando o lead da venda é dele.</small>
            </label>
            <label className="form-field">
              <span>Closer comum (%)</span>
              <input type="number" min="0" max="100" step="0.01" placeholder="vazio" value={closer} onChange={(e) => setCloser(e.target.value)} />
              <small>Quando foi ele quem fechou.</small>
            </label>
          </div>
          {/* A lista de sêniores é só leitura aqui: a marca mora na ficha de
              cada pessoa, em Equipe. Dois lugares para ligar a mesma coisa é
              como as duas acabam discordando. */}
          <div className="tiny muted" style={{ marginTop: 14 }}>
            <b>Sêniores</b>{' '}
            {seniores && seniores.length
              ? <>{seniores.map((s) => s.nome).join(' e ')} — dividem o que sobra em partes iguais
                  ({seniores.length === 2 ? 'metade para cada' : `1/${seniores.length} para cada`}).</>
              : <>nenhum marcado. Enquanto não houver sênior, a sobra da parte da equipe fica sem dono e a
                  venda aparece em &quot;não fechou em 100%&quot;.</>}
            {' '}A marca é editada na ficha da pessoa, em Equipe.
          </div>
          <div className="tiny muted" style={{ marginTop: 10 }}>
            Hoje: dono {dono || 0}% · equipe {100 - (Number(dono) || 0)}%, da qual SDR comum {sdr || 0}% e closer comum {closer || 0}%.
            Numa venda com SDR e closer comuns, cada sênior leva{' '}
            {seniores && seniores.length
              ? ((100 - (Number(dono) || 0) - (Number(sdr) || 0) - (Number(closer) || 0)) / seniores.length).toLocaleString('pt-BR', { maximumFractionDigits: 2 })
              : '—'}%.
          </div>
        </div>

        <div className="team-card">
          <strong>Divisão entre sócios</strong>
          <div className="tiny muted" style={{ margin: '6px 0 16px' }}>
            Sobre o líquido, depois das taxas da plataforma e das comissões de SDR e closer.
          </div>
          <div className="form-grid">
            {socios.map((s, i) => (
              <label className="form-field" key={s.id}>
                <span>{s.nome} (%)</span>
                <input
                  type="number" min="0" max="100" step="0.01" placeholder="vazio" value={s.percent}
                  onChange={(e) => setSocios(socios.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))}
                />
                <small>{s.email}</small>
              </label>
            ))}
          </div>
          <div className="tiny muted" style={{ marginTop: 12 }}>
            Soma: <strong>{somaSocios.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%</strong>
            {somaSocios > 100 && <span style={{ color: '#e49aa8' }}> — passou de 100%, o salvamento vai recusar</span>}
            {somaSocios > 0 && somaSocios < 100 && <span> — sobram {(100 - somaSocios).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% não atribuídos</span>}
          </div>
        </div>

        <div className="team-card">
          <strong>Horário comercial do rodízio</strong>
          <div className="tiny muted" style={{ margin: '6px 0 16px' }}>
            Fora desse horário o lead novo espera na fila em vez de ser distribuído.
          </div>
          <div className="form-grid">
            <label className="form-field">
              <span>Começa</span>
              <input type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} />
            </label>
            <label className="form-field">
              <span>Termina</span>
              <input type="time" value={fim} onChange={(e) => setFim(e.target.value)} />
            </label>
            <div className="form-field full">
              <span>Dias</span>
              <div className="card-tag-row">
                {DIAS.map((d) => (
                  <label className="checkbox-field" key={d.n}>
                    <input
                      type="checkbox"
                      style={{ width: 'auto', flex: '0 0 auto', padding: 0, margin: 0 }}
                      checked={dias.includes(d.n)}
                      onChange={(e) => setDias(e.target.checked ? [...dias, d.n].sort() : dias.filter((x) => x !== d.n))}
                    />
                    {d.nome}
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="team-card">
          <strong>Rodízio de leads</strong>
          <div className="tiny muted" style={{ margin: '6px 0 16px' }}>
            Lead parado tempo demais na mão de alguém passa para a próxima pessoa da operação.
            Conta como contato: mensagem enviada ou qualquer registro feito por uma pessoa no lead —
            o que a automação escreve não segura o lead. Fora do horário acima, ninguém gira.
          </div>
          <div className="form-grid">
            <label className="checkbox-field">
              <input
                type="checkbox"
                style={{ width: 'auto', flex: '0 0 auto', padding: 0, margin: 0 }}
                checked={giroAtivo}
                onChange={(e) => setGiroAtivo(e.target.checked)}
              />
              {giroAtivo ? 'Ligado' : 'Desligado'}
            </label>
            <label className="form-field">
              <span>Minutos sem contato</span>
              <input type="number" min="5" max="240" step="1" value={giroMin} onChange={(e) => setGiroMin(e.target.value)} />
              <small>entre 5 e 240</small>
            </label>
          </div>
          {giroAtivo && (
            <div className="tiny muted" style={{ marginTop: 12, color: '#e49aa8' }}>
              Ligado, o CRM tira lead da mão de quem não responder em {Math.max(5, Math.min(240, Number(giroMin) || 15))} minutos. Avise a equipe antes.
            </div>
          )}
        </div>

        <button className="btn primary" disabled={busy || somaSocios > 100}>
          {busy ? <LoaderCircle className="spin" size={14} /> : <Save size={14} />} Salvar divisão
        </button>
      </form>
    </div>
  );
}

export { Percent };
