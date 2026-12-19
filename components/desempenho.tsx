// Painel de desempenho da equipe: closers de um lado, SDRs do outro.
//
// A tela existe para uma conversa só — "quanto cada um fez no período" — e por
// isso ela é feita de duas tabelas e nada mais. Cada número é clicável: abre a
// lista dos leads que entraram naquela conta, para conferir na mão antes de
// cobrar alguém. Número que não dá para conferir não serve para cobrança.
//
// Quem conta é o servidor (`/api/desempenho`, que usa `lib/desempenho`). Aqui
// não há conta nenhuma além de formatar: a definição de "call feita" mora num
// lugar só, testado.
import { useEffect, useMemo, useState } from "react";
import { BarChart3, ChevronLeft, Coins, Loader2, Users } from "lucide-react";

type LinhaCloser = {
  id: string; nome: string;
  callsRecebidas: number; callsFeitas: number; noShow: number; taxaNoShow: number;
  wins: number; losses: number; fups: number; conversao: number; liquidoCents: number;
  comissaoCents: number;
};
type LinhaSdr = {
  id: string; nome: string;
  conversas: number; callsMarcadas: number; taxaAgendamento: number;
  callsFeitas: number; comparecimento: number;
  noShow: number; taxaNoShow: number;
  wins: number; fups: number; losses: number; conversao: number;
  comissaoCents: number;
};
type Item = { dealId: string; contato: string; em: string; valorCents: number };
type Fatia = { pessoaId: string; nome: string; papel: string; percent: number; centavos: number };
type Rateio = {
  saleId: string; dealId: string; lead: string; paidAt: string; caixaCents: number;
  fatias: Fatia[]; fechaCem: boolean; aviso?: string;
};
type TotalDaPessoa = {
  pessoaId: string; nome: string; funcao: string; senior: boolean; dono: boolean;
  vendas: number; comissaoCents: number;
};
type Dados = {
  periodo: { de: string; ate: string; operacao?: string };
  closers: LinhaCloser[]; sdrs: LinhaSdr[];
  detalhe: Record<string, Item[]>;
  naoReconhecidas: string[];
  comissoes: {
    config: { donoPercent: number; sdrPercent: number; closerPercent: number };
    seniores: { id: string; nome: string }[];
    rateios: Rateio[]; porPessoa: TotalDaPessoa[]; avisos: Rateio[];
    totalCaixaCents: number; totalDistribuidoCents: number;
  };
};

const dinheiro = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const porcento = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
const dia = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

const DIA = 86_400_000;
const data = (d: Date) => d.toISOString().slice(0, 10);
const hoje = () => data(new Date());
const atras = (n: number) => data(new Date(Date.now() - n * DIA));
const inicioDoMes = () => data(new Date(new Date().getFullYear(), new Date().getMonth(), 1));

const PERIODOS = [
  { id: "hoje", nome: "Hoje", de: hoje, ate: hoje },
  { id: "7", nome: "7 dias", de: () => atras(6), ate: hoje },
  { id: "mes", nome: "Este mês", de: inicioDoMes, ate: hoje },
  { id: "custom", nome: "Personalizado", de: () => atras(29), ate: hoje },
] as const;

/**
 * As colunas de cada tabela, numa lista só.
 *
 * Em lista, e não escritas à mão no JSX, porque a mesma definição serve para
 * três coisas: o cabeçalho, a célula e a chave do detalhe. Escrever três vezes
 * é como a coluna e o número de uma tabela deixam de combinar.
 */
type Coluna<T> = {
  chave: string;
  titulo: string;
  valor: (l: T) => string;
  /** Sufixo da chave do detalhe; sem ele, a célula não é clicável. */
  detalhe?: string;
  /** Destaque visual: a coluna que resume a pessoa. */
  forte?: true;
};

const COLUNAS_CLOSER: Coluna<LinhaCloser>[] = [
  { chave: "callsRecebidas", titulo: "Recebidas", valor: (l) => String(l.callsRecebidas), detalhe: "callsRecebidas" },
  { chave: "callsFeitas", titulo: "Feitas", valor: (l) => String(l.callsFeitas), detalhe: "callsFeitas" },
  /* A coluna existia e vinha de `callsRecebidas - callsFeitas`, que chamava de
     falta toda call sem resultado — inclusive a que ainda ia acontecer. Hoje
     ela conta o registro do botão No-show, e ganhou a TAXA ao lado: dois
     no-shows em três calls e dois em trinta são problemas diferentes. */
  { chave: "noShow", titulo: "No-show", valor: (l) => String(l.noShow), detalhe: "noShow" },
  { chave: "taxaNoShow", titulo: "No-show %", valor: (l) => porcento(l.taxaNoShow) },
  { chave: "wins", titulo: "WIN", valor: (l) => String(l.wins), detalhe: "wins" },
  { chave: "losses", titulo: "LOSS", valor: (l) => String(l.losses), detalhe: "losses" },
  { chave: "fups", titulo: "FUP", valor: (l) => String(l.fups), detalhe: "fups" },
  { chave: "conversao", titulo: "Conversão", valor: (l) => porcento(l.conversao), forte: true },
  { chave: "liquido", titulo: "Líquido", valor: (l) => dinheiro(l.liquidoCents), forte: true },
  { chave: "comissao", titulo: "Comissão", valor: (l) => dinheiro(l.comissaoCents), forte: true },
];

const COLUNAS_SDR: Coluna<LinhaSdr>[] = [
  { chave: "conversas", titulo: "Conversas", valor: (l) => String(l.conversas), detalhe: "conversas" },
  { chave: "callsMarcadas", titulo: "Marcadas", valor: (l) => String(l.callsMarcadas), detalhe: "callsMarcadas" },
  { chave: "taxaAgendamento", titulo: "Agendamento", valor: (l) => porcento(l.taxaAgendamento) },
  { chave: "callsFeitas", titulo: "Feitas", valor: (l) => String(l.callsFeitas), detalhe: "callsFeitas" },
  { chave: "comparecimento", titulo: "Compareceu", valor: (l) => porcento(l.comparecimento) },
  { chave: "noShow", titulo: "No-show", valor: (l) => String(l.noShow), detalhe: "noShow" },
  { chave: "taxaNoShow", titulo: "No-show %", valor: (l) => porcento(l.taxaNoShow) },
  { chave: "wins", titulo: "WIN", valor: (l) => String(l.wins), detalhe: "wins" },
  { chave: "fups", titulo: "FUP", valor: (l) => String(l.fups), detalhe: "fups" },
  { chave: "losses", titulo: "LOSS", valor: (l) => String(l.losses), detalhe: "losses" },
  { chave: "conversao", titulo: "Conversão", valor: (l) => porcento(l.conversao), forte: true },
  { chave: "comissao", titulo: "Comissão", valor: (l) => dinheiro(l.comissaoCents), forte: true },
];

function Tabela<T extends { id: string; nome: string; conversao: number }>({
  titulo, icone, linhas, colunas, papel, aoAbrir, aoAbrirPessoa,
}: {
  titulo: string; icone: React.ReactNode; linhas: T[]; colunas: Coluna<T>[];
  papel: "closer" | "sdr";
  aoAbrir: (chave: string, titulo: string) => void;
  aoAbrirPessoa: (id: string, nome: string) => void;
}) {
  if (!linhas.length) {
    return (
      <section className="panel desemp-tabela">
        <header className="desemp-cabeca">{icone}<h3>{titulo}</h3></header>
        <p className="desemp-vazio">Ninguém com movimento neste período.</p>
      </section>
    );
  }
  return (
    <section className="panel desemp-tabela">
      <header className="desemp-cabeca">{icone}<h3>{titulo}</h3><span>{linhas.length}</span></header>
      {/* A tabela rola de lado dentro da própria caixa: são nove colunas de
          número, e espremê-las num celular tornaria todas ilegíveis. */}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Pessoa</th>
              {colunas.map((c) => <th key={c.chave} className="number">{c.titulo}</th>)}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={l.id}>
                <td className="desemp-posicao">{i + 1}</td>
                <td>
                  <button type="button" className="desemp-pessoa" onClick={() => aoAbrirPessoa(l.id, l.nome)}>{l.nome}</button>
                </td>
                {colunas.map((c) => {
                  const texto = c.valor(l);
                  const chave = c.detalhe ? `${papel}:${l.id}:${c.detalhe}` : "";
                  return (
                    <td key={c.chave} className={`number${c.forte ? " desemp-forte" : ""}`}>
                      {chave
                        ? <button type="button" className="desemp-numero" onClick={() => aoAbrir(chave, `${l.nome} · ${c.titulo}`)}>{texto}</button>
                        : texto}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * Comparação de conversão, em barras.
 *
 * Barra, e não gráfico de linha ou pizza: a pergunta é "quem converte mais",
 * que é comparar grandezas lado a lado. A escala vai até a maior conversão do
 * período, e não até 100%, senão com todo mundo abaixo de 20% as barras ficam
 * todas do mesmo tamanho — do tamanho de nada.
 */
function Barras({ titulo, linhas }: { titulo: string; linhas: { id: string; nome: string; conversao: number }[] }) {
  const teto = Math.max(10, ...linhas.map((l) => l.conversao));
  if (!linhas.length) return null;
  return (
    <div className="desemp-barras">
      <h4>{titulo}</h4>
      {linhas.map((l) => (
        <div className="desemp-barra" key={l.id}>
          <span>{l.nome}</span>
          <div className="desemp-trilho"><i style={{ width: `${(l.conversao / teto) * 100}%` }} /></div>
          <strong>{porcento(l.conversao)}</strong>
        </div>
      ))}
    </div>
  );
}

/**
 * Comissões do período: quanto cada um leva, e de onde saiu.
 *
 * As duas metades existem por motivos diferentes. O total é o que se paga; a
 * LISTA é o que se mostra para quem discorda do total. Comissão sem a lista ao
 * lado é um número que ninguém consegue refazer, e no fim do mês isso vira
 * conversa em vez de pagamento.
 *
 * A promessa da tela é que **cada venda fecha em 100% do caixa**: dono, SDR,
 * closer e os sêniores somam exatamente o que entrou. A coluna "Soma" existe
 * para provar isso linha a linha, e não para enfeitar — um centavo perdido num
 * arredondamento é o tipo de coisa que só aparece quando alguém confere.
 */
function Comissoes({ dados }: { dados: Dados }) {
  const { comissoes } = dados;
  const { config, seniores } = comissoes;
  const [pessoa, setPessoa] = useState("");
  const rateios = pessoa
    ? comissoes.rateios.filter((r) => r.fatias.some((f) => f.pessoaId === pessoa))
    : comissoes.rateios;

  const deQuem = (r: Rateio, papel: string, pessoaId?: string) =>
    r.fatias.find((f) => f.papel === papel && (!pessoaId || f.pessoaId === pessoaId));

  if (!comissoes.rateios.length) {
    return (
      <section className="panel desemp-tabela">
        <header className="desemp-cabeca"><Coins size={17} /><h3>Comissões</h3></header>
        <p className="desemp-vazio">Nenhuma venda amarrada a um lead neste período.</p>
      </section>
    );
  }

  return (
    <>
      <section className="panel desemp-tabela">
        <header className="desemp-cabeca">
          <Coins size={17} /><h3>Comissões do período</h3>
          <span>{dinheiro(comissoes.totalDistribuidoCents)}</span>
        </header>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Pessoa</th><th>Papel</th>
                <th className="number">Vendas</th>
                <th className="number">Comissão</th>
              </tr>
            </thead>
            <tbody>
              {comissoes.porPessoa.map((p) => (
                <tr key={p.pessoaId}>
                  <td>
                    <button type="button" className="desemp-pessoa" onClick={() => setPessoa(pessoa === p.pessoaId ? "" : p.pessoaId)}>{p.nome}</button>
                    {p.senior && <small className="desemp-selo">Sênior</small>}
                    {p.dono && <small className="desemp-selo">Dono</small>}
                  </td>
                  <td>{p.dono ? "Dono" : p.funcao || "—"}</td>
                  <td className="number">{p.vendas}</td>
                  <td className="number desemp-forte">{dinheiro(p.comissaoCents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>Total do período · caixa {dinheiro(comissoes.totalCaixaCents)}</td>
                <td className="number">{comissoes.rateios.length}</td>
                <td className="number desemp-forte">{dinheiro(comissoes.totalDistribuidoCents)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="desemp-nota">
          A base é o caixa da operação de cada venda (líquido + a parte dos coprodutores), o mesmo do card de caixa do dashboard.
          O dono leva {config.donoPercent}% de toda venda; dos {100 - config.donoPercent}% restantes saem SDR comum {config.sdrPercent}% e closer comum {config.closerPercent}%,
          e o que sobra é dividido igualmente entre {seniores.length ? seniores.map((s) => s.nome).join(" e ") : "os sêniores"} — participando da venda ou não.
          Sênior não recebe pelo papel.
        </p>
      </section>

      <section className="panel desemp-tabela">
        <header className="desemp-cabeca">
          <Coins size={17} />
          <h3>Venda por venda{pessoa ? " · " + (comissoes.porPessoa.find((p) => p.pessoaId === pessoa)?.nome ?? "") : ""}</h3>
          <span>{rateios.length}</span>
          {pessoa && <button type="button" className="text-btn" onClick={() => setPessoa("")}>Ver todas</button>}
        </header>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Quando</th><th>Lead</th>
                <th className="number">Caixa</th>
                <th className="number">Dono {config.donoPercent}%</th>
                <th className="number">SDR</th>
                <th className="number">Closer</th>
                {seniores.map((s) => <th key={s.id} className="number">{s.nome.split(" ")[0]}</th>)}
                <th className="number">Soma</th>
              </tr>
            </thead>
            <tbody>
              {rateios.map((r) => {
                const soma = r.fatias.reduce((n, f) => n + f.centavos, 0);
                const sdr = deQuem(r, "SDR");
                const closer = deQuem(r, "Closer");
                return (
                  <tr key={r.saleId}>
                    <td>{dia(r.paidAt)}</td>
                    <td><b>{r.lead}</b>{r.aviso && <small className="desemp-aviso">{r.aviso}</small>}</td>
                    <td className="number">{dinheiro(r.caixaCents)}</td>
                    <td className="number">{dinheiro(deQuem(r, "Dono")?.centavos ?? 0)}</td>
                    <td className="number">{sdr ? <>{dinheiro(sdr.centavos)}<small>{sdr.nome}</small></> : "—"}</td>
                    <td className="number">{closer ? <>{dinheiro(closer.centavos)}<small>{closer.nome}</small></> : "—"}</td>
                    {seniores.map((s) => {
                      const f = deQuem(r, "Sênior", s.id);
                      return <td key={s.id} className="number">{f ? <>{dinheiro(f.centavos)}<small>{porcento(f.percent)}</small></> : "—"}</td>;
                    })}
                    {/* A prova: a soma tem de ser o caixa, centavo a centavo. */}
                    <td className={"number " + (r.fechaCem ? "desemp-forte" : "desemp-nao-fecha")}>
                      {dinheiro(soma)}{!r.fechaCem && <small>não fecha</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {comissoes.avisos.length > 0 && (
        <div className="note-box wide">
          <Coins size={18} />
          <div>
            {/* Venda que o CRM não soube repartir inteira aparece aqui em vez
                de sumir: foi assim que dinheiro já desapareceu do painel. */}
            <b>Venda que não fechou em 100% ({comissoes.avisos.length})</b>
            <p>{comissoes.avisos.map((r) => dia(r.paidAt) + " · " + r.lead + " · " + dinheiro(r.caixaCents) + " — " + (r.aviso ?? "soma diferente do caixa")).join(" | ")}</p>
          </div>
        </div>
      )}
    </>
  );
}

export function Desempenho({ projetos, operacaoAtual }: { projetos: string[]; operacaoAtual?: string }) {
  const [periodo, setPeriodo] = useState<string>("mes");
  const [de, setDe] = useState(inicioDoMes());
  const [ate, setAte] = useState(hoje());
  const [operacao, setOperacao] = useState(operacaoAtual ?? "");
  const [visao, setVisao] = useState<"desempenho" | "comissoes">("desempenho");
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  /* `aberto` guarda o que a pessoa pediu para conferir. Duas formas:
     um numero so (clicou na celula) ou a pessoa inteira (clicou no nome), que
     abre todas as contas dela de uma vez. A segunda e a que se usa para
     conferir antes de cobrar: ver WIN sem ver LOSS nao resolve conversa
     nenhuma. */
  const [aberto, setAberto] = useState<
    | { tipo: "numero"; chave: string; titulo: string }
    | { tipo: "pessoa"; papel: "closer" | "sdr"; id: string; titulo: string }
    | null
  >(null);

  // Trocar o atalho de período reescreve as duas datas; "Personalizado" deixa
  // os campos no comando de quem está olhando.
  useEffect(() => {
    const p = PERIODOS.find((x) => x.id === periodo);
    if (!p || p.id === "custom") return;
    setDe(p.de());
    setAte(p.ate());
  }, [periodo]);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro("");
    const q = new URLSearchParams({ de, ate });
    if (operacao) q.set("operacao", operacao);
    fetch(`/api/desempenho?${q}`, { credentials: "same-origin" })
      .then(async (r) => {
        const j = await r.json() as Dados & { error?: string };
        if (!vivo) return;
        if (!r.ok) { setErro(j.error || "Não foi possível carregar."); setDados(null); return; }
        setDados(j);
      })
      .catch(() => { if (vivo) setErro("Não foi possível carregar."); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [de, ate, operacao]);

  /* O que mostrar no detalhe.
     Um numero so vira uma secao; a pessoa inteira vira uma secao por conta
     dela, na mesma ordem das colunas da tabela, para a leitura bater com o que
     estava na linha. */
  const secoes = useMemo(() => {
    if (!aberto || !dados) return [] as { titulo: string; itens: Item[] }[];
    if (aberto.tipo === "numero") return [{ titulo: aberto.titulo, itens: dados.detalhe[aberto.chave] ?? [] }];
    const colunas: Coluna<never>[] = aberto.papel === "closer"
      ? (COLUNAS_CLOSER as unknown as Coluna<never>[])
      : (COLUNAS_SDR as unknown as Coluna<never>[]);
    return colunas
      .filter((c) => c.detalhe)
      .map((c) => ({ titulo: c.titulo, itens: dados.detalhe[`${aberto.papel}:${aberto.id}:${c.detalhe}`] ?? [] }))
      .filter((sec) => sec.itens.length > 0);
  }, [aberto, dados]);

  if (aberto) {
    const total = secoes.reduce((n, sec) => n + sec.itens.length, 0);
    return (
      <section className="panel desemp-detalhe">
        <header className="desemp-cabeca">
          <button type="button" className="text-btn" onClick={() => setAberto(null)}><ChevronLeft size={15} /> Voltar</button>
          <h3>{aberto.titulo}</h3>
          <span>{total}</span>
        </header>
        {total === 0 && <p className="desemp-vazio">Nenhum lead neste período.</p>}
        {secoes.map((sec) => (
          <div key={sec.titulo} className="desemp-secao">
            {aberto.tipo === "pessoa" && <h4>{sec.titulo} <small>{sec.itens.length}</small></h4>}
            <div className="table-scroll">
              <table>
                <thead><tr><th>Lead</th><th>Quando</th><th className="number">Líquido</th></tr></thead>
                <tbody>
                  {sec.itens.map((i) => (
                    <tr key={sec.titulo + i.dealId + i.em}>
                      <td><b>{i.contato}</b></td>
                      <td>{dia(i.em)}</td>
                      <td className="number">{i.valorCents ? dinheiro(i.valorCents) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>
    );
  }

  return (
    <>
      <div className="filterbar desemp-filtros">
        <div className="view-switch">
          {PERIODOS.map((p) => (
            <button key={p.id} className={periodo === p.id ? "active" : ""} onClick={() => setPeriodo(p.id)}>{p.nome}</button>
          ))}
        </div>
        {periodo === "custom" && (
          <div className="filter-group desemp-datas">
            <label>De <input type="date" value={de} max={ate} onChange={(e) => setDe(e.target.value)} /></label>
            <label>até <input type="date" value={ate} min={de} max={hoje()} onChange={(e) => setAte(e.target.value)} /></label>
          </div>
        )}
        <div className="select-wrap">
          <select value={operacao} onChange={(e) => setOperacao(e.target.value)} aria-label="Operação">
            <option value="">Todas as operações</option>
            {projetos.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        {/* As duas visões saem da MESMA resposta: trocar aqui não busca nada de
            novo, e os dois números nunca discordam por causa de um período que
            mudou no meio. */}
        <div className="view-switch">
          <button className={visao === "desempenho" ? "active" : ""} onClick={() => setVisao("desempenho")}>Desempenho</button>
          <button className={visao === "comissoes" ? "active" : ""} onClick={() => setVisao("comissoes")}>Comissões</button>
        </div>
      </div>

      {carregando && <p className="desemp-vazio"><Loader2 className="spin" size={15} /> Somando o período…</p>}
      {erro && <p className="desemp-vazio">{erro}</p>}

      {dados && !carregando && visao === "comissoes" && <Comissoes dados={dados} />}

      {dados && !carregando && visao === "desempenho" && (
        <>
          <div className="desemp-par">
            <Tabela
              titulo="Closers" icone={<BarChart3 size={17} />} papel="closer"
              linhas={dados.closers} colunas={COLUNAS_CLOSER} aoAbrir={(chave, titulo) => setAberto({ tipo: "numero", chave, titulo })}
              aoAbrirPessoa={(id, nome) => setAberto({ tipo: "pessoa", papel: "closer", id, titulo: nome })}
            />
            <Tabela
              titulo="SDRs" icone={<Users size={17} />} papel="sdr"
              linhas={dados.sdrs} colunas={COLUNAS_SDR}
              aoAbrir={(chave, titulo) => setAberto({ tipo: "numero", chave, titulo })}
              aoAbrirPessoa={(id, nome) => setAberto({ tipo: "pessoa", papel: "sdr", id, titulo: nome })}
            />
          </div>

          <div className="panel desemp-grafico">
            <Barras titulo="Conversão dos closers (WIN ÷ calls feitas)" linhas={dados.closers} />
            <Barras titulo="Conversão dos SDRs (WIN ÷ calls feitas dos leads dele)" linhas={dados.sdrs} />
          </div>

          {dados.naoReconhecidas.length > 0 && (
            <div className="note-box wide">
              <BarChart3 size={18} />
              <div>
                <b>Movimento que a contagem não reconheceu</b>
                {/* Aparece em vez de sumir calado: frase de histórico que o
                    leitor não entende é número faltando em alguma linha. */}
                <p>{dados.naoReconhecidas.join(" · ")}</p>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
