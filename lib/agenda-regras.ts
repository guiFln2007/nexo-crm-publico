// A disponibilidade do closer: o que se repete toda semana e o que vale só
// num dia.
//
// Eram chips por dia da semana, guardados no documento do CRM. Viraram duas
// coisas separadas, porque são duas perguntas diferentes:
//
// - **Regra semanal**: "atendo toda terça das 14h às 18h". Muda pouco.
// - **Exceção do dia**: "nesta terça não atendo" ou "neste sábado, só hoje,
//   das 9h às 11h". Muda toda semana.
//
// Sem a segunda, a única forma de marcar uma folga era apagar a regra e
// recriá-la depois — e quem esquecia de recriar sumia da agenda do time.
//
// As duas moram em tabela, e não no documento: a agenda consulta por intervalo
// (a semana que está na tela), e carregar meio megabyte de documento para
// desenhar cinco colunas é o tipo de leitura que derrubou o banco em 20/11.

export type Regra = { id: string; memberId: string; dia: number; inicio: string; fim: string };
export type Excecao = {
  id: string; memberId: string; data: string;
  /** `livre` abre horário num dia; `bloqueado` fecha o que a regra abria. */
  tipo: "livre" | "bloqueado";
  /** Vazio em `bloqueado` significa o dia inteiro. */
  inicio: string | null; fim: string | null;
};
export type Faixa = { inicio: string; fim: string };

export const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;
/**
 * O FIM de uma faixa pode ser a meia-noite do dia seguinte.
 *
 * A grade vai de 00:00 a 24:00, então o último bloco do dia é 23:30–24:00 —
 * e "24:00" não passa por `HORA_VALIDA`, que descreve um horário do relógio.
 * Sem esta segunda forma, o bloco das 23:30 era descartado em silêncio pelo
 * `unir` e o closer não conseguia abrir a última meia hora do dia.
 */
export const HORA_FIM_VALIDA = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
export const DATA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;

export const minutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const paraHora = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Junta faixas que se tocam ou se sobrepõem, e ordena. */
export function unir(faixas: Faixa[]): Faixa[] {
  const ordenadas = faixas
    .filter((f) => HORA_VALIDA.test(f.inicio) && HORA_FIM_VALIDA.test(f.fim) && minutos(f.fim) > minutos(f.inicio))
    .sort((a, b) => minutos(a.inicio) - minutos(b.inicio));
  const out: Faixa[] = [];
  for (const f of ordenadas) {
    const ultima = out[out.length - 1];
    // Encostar conta como sobrepor: 09:00–12:00 e 12:00–14:00 é um bloco só de
    // 09:00 às 14:00, e desenhar dois pedaços coladinhos é ruído na tela.
    if (ultima && minutos(f.inicio) <= minutos(ultima.fim)) {
      if (minutos(f.fim) > minutos(ultima.fim)) ultima.fim = f.fim;
    } else out.push({ ...f });
  }
  return out;
}

/** Tira de `base` tudo o que `cortes` cobre. */
export function subtrair(base: Faixa[], cortes: Faixa[]): Faixa[] {
  let atual = unir(base);
  for (const corte of unir(cortes)) {
    const ci = minutos(corte.inicio), cf = minutos(corte.fim);
    const proximo: Faixa[] = [];
    for (const f of atual) {
      const fi = minutos(f.inicio), ff = minutos(f.fim);
      if (cf <= fi || ci >= ff) { proximo.push(f); continue; }   // não encosta
      if (ci > fi) proximo.push({ inicio: f.inicio, fim: corte.inicio });   // sobra antes
      if (cf < ff) proximo.push({ inicio: corte.fim, fim: f.fim });         // sobra depois
    }
    atual = proximo;
  }
  return atual;
}

/**
 * As faixas em que a pessoa atende num dia.
 *
 * A ordem importa: a regra semanal é o ponto de partida, a exceção `livre`
 * acrescenta, e a `bloqueado` corta por último — porque bloquear é o que a
 * pessoa faz para dizer "hoje não", e isso tem de vencer o resto.
 */
export function janelasDoDia(opcoes: {
  diaDaSemana: number; data: string; regras: Regra[]; excecoes: Excecao[];
}): Faixa[] {
  const { diaDaSemana, data, regras, excecoes } = opcoes;
  const doDia = excecoes.filter((e) => e.data === data);

  // Bloqueio sem horário é o dia inteiro: nem a regra nem o "livre" sobrevivem.
  if (doDia.some((e) => e.tipo === "bloqueado" && !e.inicio)) return [];

  const semanais = regras.filter((r) => r.dia === diaDaSemana).map((r) => ({ inicio: r.inicio, fim: r.fim }));
  const extras = doDia.filter((e) => e.tipo === "livre" && e.inicio && e.fim)
    .map((e) => ({ inicio: e.inicio!, fim: e.fim! }));
  const cortes = doDia.filter((e) => e.tipo === "bloqueado" && e.inicio && e.fim)
    .map((e) => ({ inicio: e.inicio!, fim: e.fim! }));

  return subtrair(unir([...semanais, ...extras]), cortes);
}

export type Ocupacao = { ownerId: string; start: string; duration: number };

/**
 * Os blocos de 30 minutos de um dia, com o que cada um é para quem olha.
 *
 * `livre` é o que o SDR pode clicar para marcar. `ocupado` existe para ele
 * saber que o horário já foi — sem dizer de quem é a call, que é informação do
 * outro SDR.
 */
export function blocosDoDia(opcoes: {
  data: string; diaDaSemana: number; regras: Regra[]; excecoes: Excecao[];
  ocupacao: Ocupacao[]; passo?: number; de?: string; ate?: string;
  instante: (data: string, hora: string) => number;
  agora?: number; duracao?: number;
}) {
  const { data, diaDaSemana, regras, excecoes, ocupacao, instante } = opcoes;
  const passo = opcoes.passo ?? 30;
  /* O DIA INTEIRO por padrão, 00:00 às 24:00.
     Era 07:00–22:00, e esse teto decidia pelo closer: quem atende de
     madrugada, ou fecha call às 23h, não tinha bloco onde clicar. Quem quiser
     recortar passa `de`/`ate`; ninguém mais recorta por padrão. */
  const inicioGrade = minutos(opcoes.de ?? "00:00");
  const fimGrade = minutos(opcoes.ate ?? "24:00");
  const agora = opcoes.agora ?? Date.now();
  const duracao = opcoes.duracao ?? passo;

  const janelas = janelasDoDia({ diaDaSemana, data, regras, excecoes });
  const dentroDeJanela = (m: number) => janelas.some((j) => m >= minutos(j.inicio) && m + duracao <= minutos(j.fim));

  const blocos: { hora: string; estado: "livre" | "ocupado" | "fora" | "passado" }[] = [];
  for (let m = inicioGrade; m + passo <= fimGrade; m += passo) {
    const hora = paraHora(m);
    const comeca = instante(data, hora), termina = comeca + duracao * 60_000;
    const temCall = ocupacao.some((o) => {
      const i = Date.parse(o.start), f = i + o.duration * 60_000;
      return comeca < f && termina > i;
    });
    blocos.push({
      hora,
      estado: temCall ? "ocupado"
        : !dentroDeJanela(m) ? "fora"
          : comeca <= agora ? "passado" : "livre",
    });
  }
  return { janelas, blocos };
}

/**
 * A faixa que ATRAVESSA A MEIA-NOITE, partida em pedaços de um dia.
 *
 * "22:00 às 03:00" é uma coisa só na cabeça de quem atende, e duas no banco:
 * a disponibilidade é guardada por DIA (regra do dia da semana, exceção de uma
 * data), e toda a conta de faixas — `unir`, `subtrair`, a grade, as pílulas do
 * SDR — pressupõe início e fim dentro do mesmo dia. Guardar "fim menor que o
 * início" obrigaria cada uma dessas contas a saber da volta, e `unir` já
 * descartava a faixa invertida em silêncio: era por aqui que a terça 22h–03h
 * desaparecia sem erro nenhum.
 *
 * Então a faixa é partida na porta: terça 22:00–24:00 e quarta 00:00–03:00.
 * Cada pedaço é um dia normal para o resto do código, a call das 02:00 nasce
 * na QUARTA — que é a data certa — e a grade desenha as duas pontas em suas
 * colunas.
 *
 * `00:00` como FIM é a meia-noite que FECHA o dia, não uma faixa de duração
 * zero: quem escolhe "até 00:00" quer até o fim daquele dia.
 */
export function fatiarNaMeiaNoite(inicio: string, fim: string): { diasDepois: number; inicio: string; fim: string }[] {
  const i = minutos(inicio), f = minutos(fim);
  if (f === 0) return [{ diasDepois: 0, inicio, fim: "24:00" }];
  if (f > i) return [{ diasDepois: 0, inicio, fim }];
  return [
    { diasDepois: 0, inicio, fim: "24:00" },
    { diasDepois: 1, inicio: "00:00", fim },
  ];
}

/** Um horário que o SDR pode clicar para marcar. */
export type HorarioLivre = {
  /** Minutos desde a meia-noite — a posição dele na grade. */
  minuto: number;
  /** "22:30", como aparece na pílula. */
  hora: string;
  /** O instante exato, em ISO. */
  inicioISO: string;
  /** De quem é a agenda que abriu este horário. */
  memberId: string;
};

/**
 * OS HORÁRIOS QUE O SDR PODE MARCAR NUM DIA. Fonte única.
 *
 * Esta função é a única resposta para "que horários existem" em qualquer lugar
 * do CRM: as pílulas da Agenda e a mini agenda do modal de marcar call — o que
 * abre pelo card do pipeline, pela ficha do lead e pelo cabeçalho. Antes eram
 * duas contas parecidas em dois arquivos, e elas DIVERGIAM: a grade andava de
 * hora em hora e a do modal de meia em meia, então o mesmo closer oferecia
 * 04:00, 05:00, 06:00 numa tela e 04:00, 04:30, 05:00, 05:30, 06:00 na outra.
 *
 * As regras, todas elas:
 *
 * - o primeiro começo é o INÍCIO DA FAIXA, não a hora cheia. Faixa que abre
 *   às 22:30 oferece 22:30;
 * - o último é o que ainda CABE INTEIRO: faixa até 03:00, com call de uma
 *   hora, termina em 02:00;
 * - nada no passado (com uma folga, que é o tempo de alguém atender);
 * - nada em cima de call já marcada DAQUELE closer;
 * - nada em cima de horário que outro closer já ofereceu, porque pílula de uma
 *   hora desenhada sobre outra fica ilegível — a primeira a chegar fica com
 *   ele, que é a ordem em que os closers entram na lista.
 *
 * **Faixa mais curta que a call não rende horário nenhum**, e isso é de
 * propósito: call de uma hora não cabe em meia hora. Quem precisa AVISAR que a
 * faixa é curta usa `faixaCurta`.
 */
export function horariosQueCabem(opcoes: {
  data: string;
  /** As janelas de cada pessoa, na ordem em que elas aparecem na tela. */
  porMembro: { memberId: string; janelas: Faixa[] }[];
  ocupacao: Ocupacao[];
  duracao: number;
  instante: (data: string, hora: string) => number;
  agora: number;
  /** Folga antes de oferecer um horário. Zero oferece até o minuto que vem. */
  folgaMinutos?: number;
}): HorarioLivre[] {
  const { data, porMembro, ocupacao, duracao, instante, agora } = opcoes;
  const limite = agora + (opcoes.folgaMinutos ?? 15) * 60_000;
  const fora: HorarioLivre[] = [];
  const jaTem = (m: number) => fora.some((x) => m < x.minuto + duracao && m + duracao > x.minuto);

  for (const quem of porMembro) {
    for (const janela of unir(quem.janelas)) {
      const fim = minutos(janela.fim);
      for (let m = minutos(janela.inicio); m + duracao <= fim; m += duracao) {
        if (jaTem(m)) continue;
        const hora = paraHora(m);
        const comeca = instante(data, hora);
        if (comeca < limite) continue;
        const termina = comeca + duracao * 60_000;
        const batendo = ocupacao.some((o) => {
          if (o.ownerId !== quem.memberId) return false;
          const i = Date.parse(o.start);
          return comeca < i + o.duration * 60_000 && termina > i;
        });
        if (batendo) continue;
        fora.push({ minuto: m, hora, inicioISO: new Date(comeca).toISOString(), memberId: quem.memberId });
      }
    }
  }
  return fora.sort((a, b) => a.minuto - b.minuto);
}

/**
 * A faixa é curta demais para caber uma call?
 *
 * Existe porque um clique solto na grade abre MEIA HORA, e meia hora não
 * recebe uma call de uma hora: o closer liberava, via o bloco verde na agenda
 * dele e ninguém conseguia marcar — sem erro, sem aviso, sem nada. Foi
 * exatamente o que aconteceu em 02/12 com a quarta das 22:00 às 22:30.
 */
export function faixaCurta(inicio: string, fim: string, duracao: number) {
  const i = minutos(inicio);
  const f = minutos(fim) <= i ? minutos(fim) + 24 * 60 : minutos(fim);
  return f - i < duracao;
}

/** Uma faixa nova encosta em outra já cadastrada no mesmo dia? */
export function conflita(nova: Faixa, existentes: Faixa[]): boolean {
  const i = minutos(nova.inicio), f = minutos(nova.fim);
  return existentes.some((x) => i < minutos(x.fim) && f > minutos(x.inicio));
}
