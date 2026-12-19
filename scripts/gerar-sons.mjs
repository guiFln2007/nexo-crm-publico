// Os sons de venda, sintetizados aqui.
//
// Som de caixa registradora é fácil de achar na internet e difícil de usar: o
// da Utmify e o da Hotmart são deles, e "achei no Google" não é licença. Como
// o som que a gente quer é simples — duas notas de sino com um tilintar —,
// sai mais barato FAZER do que procurar: o arquivo nasce aqui, de senos e
// ruído, e não tem dono além deste repositório.
//
//   node scripts/gerar-sons.mjs
//
// Quatro opções, porque "cha-ching" quer dizer coisas diferentes para cada um:
//
//   forte   o PADRÃO: gaveta batendo e duas moedas agudas por cima, alto
//   caixa   as duas notas da gaveta abrindo, com o tilintar metálico
//   moeda   a moeda caindo na bancada: um toque agudo e curto
//   sino    discreto, para quem trabalha com gente por perto
//
// Todos de 22050 Hz, 16 bits, mono — o mesmo formato dos que já estavam em
// public/sounds, e leves o bastante para não atrasar a página.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const TAXA = 22050;

/** Envelope exponencial: sobe quase instantâneo e cai com meia-vida. */
const decai = (t, ataque, queda) =>
  (t < ataque ? t / ataque : Math.exp(-(t - ataque) / queda));

/**
 * Uma nota: a fundamental mais os harmônicos que dão o timbre de metal.
 *
 * O que faz soar como sino, e não como apito, são os parciais NÃO inteiros
 * (2.76, 5.40): num sino de verdade eles não são múltiplos exatos da
 * fundamental, e é essa dissonância leve que o ouvido reconhece.
 */
function sino(amostras, { inicio, freq, dur, ganho = 1, parciais = [1, 2.76, 5.4, 8.93], queda = 0.18 }) {
  const i0 = Math.round(inicio * TAXA), n = Math.round(dur * TAXA);
  for (let i = 0; i < n; i += 1) {
    const t = i / TAXA;
    const env = decai(t, 0.002, queda);
    let v = 0;
    parciais.forEach((p, k) => { v += Math.sin(2 * Math.PI * freq * p * t) / (k + 1.6); });
    amostras[i0 + i] = (amostras[i0 + i] ?? 0) + v * env * ganho;
  }
}

/** O tilintar: ruído filtrado curtinho, que é o metal raspando no metal. */
function tilintar(amostras, { inicio, dur, ganho = 0.25, corte = 0.35 }) {
  const i0 = Math.round(inicio * TAXA), n = Math.round(dur * TAXA);
  let anterior = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / TAXA;
    const bruto = Math.random() * 2 - 1;
    // Passa-alta simples: o que sobra do ruído é o brilho, sem o ronco.
    const filtrado = bruto - anterior * corte;
    anterior = bruto;
    amostras[i0 + i] = (amostras[i0 + i] ?? 0) + filtrado * decai(t, 0.001, 0.05) * ganho;
  }
}

/**
 * A GAVETA batendo: o baque grave e curto que abre o cha-ching.
 *
 * O `tilintar` daqui de cima é passa-ALTA: ele faz o brilho do metal e some.
 * O baque é o contrário — ruído passa-BAIXA, que é madeira e mola, não
 * metal. Sem ele o som fica só agudo e some no alto-falante do celular, que
 * é exatamente o que faz um aviso de venda passar despercebido no bolso.
 */
function baque(amostras, { inicio, dur = 0.12, ganho = 0.5, corte = 0.12 }) {
  const i0 = Math.round(inicio * TAXA), n = Math.round(dur * TAXA);
  let filtrado = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / TAXA;
    // Passa-baixa de um polo: o ruído perde o chiado e vira impacto.
    filtrado += (Math.random() * 2 - 1 - filtrado) * corte;
    // Um seno grave junto dá o corpo que o ruído sozinho não tem.
    const corpo = Math.sin(2 * Math.PI * 165 * t) * 0.6;
    amostras[i0 + i] = (amostras[i0 + i] ?? 0) + (filtrado * 3 + corpo) * decai(t, 0.001, 0.035) * ganho;
  }
}

/**
 * Compressão suave, para o aviso SOAR alto e não só medir alto.
 *
 * Todo arquivo daqui sai normalizado no mesmo pico, então pico não diferencia
 * nada: quem decide se a pessoa ouve o celular no bolso é a ENERGIA MÉDIA. Um
 * cha-ching é quase todo transiente — um estouro curto e uma cauda baixa —, e
 * normalizar pelo estouro deixa a cauda no chão. A tangente hiperbólica
 * aproxima os dois: amassa o pico e levanta o resto, que é o que todo aviso de
 * plataforma faz. Acima de uns 3,5 começa a distorcer de forma audível.
 */
function comprimir(amostras, quanto = 2.6) {
  let pico = 0;
  for (const v of amostras) pico = Math.max(pico, Math.abs(v || 0));
  if (!pico) return amostras;
  const teto = Math.tanh(quanto);
  for (let i = 0; i < amostras.length; i += 1) {
    amostras[i] = Math.tanh(((amostras[i] ?? 0) / pico) * quanto) / teto;
  }
  return amostras;
}

function paraWav(amostras) {
  // Normaliza com folga de 1 dB: som que estoura no digital chia no celular.
  let pico = 0;
  for (const v of amostras) pico = Math.max(pico, Math.abs(v || 0));
  const escala = pico > 0 ? 0.89 / pico : 1;

  const n = amostras.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);          // PCM
  buf.writeUInt16LE(1, 22);          // mono
  buf.writeUInt32LE(TAXA, 24);
  buf.writeUInt32LE(TAXA * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    const v = Math.max(-1, Math.min(1, (amostras[i] ?? 0) * escala));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

const vazio = (segundos) => new Float64Array(Math.round(segundos * TAXA));

const SONS = {
  /* O PADRÃO desde 01/12: gaveta registradora, brilhante e alta.
     É o estilo que o Gui pediu, construido aqui do zero: nenhum arquivo de
     terceiro entrou no projeto, nem o da Kiwify, nem o da Utmify, nem o da
     Hotmart. São três gestos em um segundo:
       1. a gaveta batendo (baque grave, 0,00 s);
       2. a primeira moeda, aguda (0,06 s);
       3. a segunda moeda, uma terça acima e com mais cauda (0,17 s).
     As moedas são parciais MUITO altos e queda curta: é isso que dá o brilho
     que atravessa alto-falante de celular. O ganho está no teto porque este
     aviso é para ser ouvido do outro lado da sala. */
  "venda-forte": () => {
    const a = vazio(1.05);
    baque(a, { inicio: 0, dur: 0.2, ganho: 1.15, corte: 0.09 });
    sino(a, { inicio: 0.06, freq: 1760, dur: 0.6, ganho: 0.95, parciais: [1, 2.9, 5.7, 9.2], queda: 0.12 });
    tilintar(a, { inicio: 0.06, dur: 0.05, ganho: 0.32 });
    sino(a, { inicio: 0.17, freq: 2217.46, dur: 0.88, ganho: 1, parciais: [1, 2.76, 5.4, 8.93, 13.1], queda: 0.26 });
    tilintar(a, { inicio: 0.17, dur: 0.06, ganho: 0.28 });
    // O rabo: a moeda rodando na bancada antes de parar.
    sino(a, { inicio: 0.3, freq: 3520, dur: 0.6, ganho: 0.3, parciais: [1, 2.4], queda: 0.18 });
    return comprimir(a);
  },
  /* A gaveta: duas notas em quinta (dó#6 e sol#6), a segunda um instante
     depois, com o tilintar por cima. É o "cha-CHING" clássico. */
  "venda-caixa": () => {
    const a = vazio(1.1);
    tilintar(a, { inicio: 0, dur: 0.09, ganho: 0.3 });
    sino(a, { inicio: 0.005, freq: 1108.73, dur: 0.75, ganho: 0.9, queda: 0.1 });
    sino(a, { inicio: 0.115, freq: 1661.22, dur: 0.95, ganho: 1, queda: 0.22 });
    tilintar(a, { inicio: 0.115, dur: 0.07, ganho: 0.22 });
    return a;
  },
  /* A moeda: um toque só, agudo e curto, com um harmônico alto que dá o
     "tim" de metal batendo na bancada. */
  "venda-moeda": () => {
    const a = vazio(0.7);
    sino(a, { inicio: 0, freq: 2093, dur: 0.5, ganho: 1, parciais: [1, 2.4, 4.3], queda: 0.07 });
    sino(a, { inicio: 0.035, freq: 3135.96, dur: 0.45, ganho: 0.5, parciais: [1, 2.1], queda: 0.09 });
    tilintar(a, { inicio: 0, dur: 0.05, ganho: 0.18 });
    return a;
  },
  /* O discreto: duas notas suaves, sem ruído nenhum. Para quem atende call
     com o CRM aberto e não quer um caixa de supermercado na reunião. */
  "venda-sino": () => {
    const a = vazio(1.3);
    sino(a, { inicio: 0, freq: 880, dur: 0.9, ganho: 0.75, parciais: [1, 2, 3.01], queda: 0.26 });
    sino(a, { inicio: 0.16, freq: 1318.51, dur: 1.1, ganho: 0.8, parciais: [1, 2, 3.01], queda: 0.34 });
    return a;
  },
  /* O aviso de call: TRÊS notas subindo, e nenhum tilintar.
     Precisa ser reconhecível de costas e não pode ser confundido com venda —
     o closer tem de saber, sem olhar a tela, se o que chegou é dinheiro ou
     compromisso. Por isso sobe (lá, dó#, mi) onde o som de venda desce, e é
     só seno: ruído é o que faz o som de caixa soar como caixa. */
  call: () => {
    const a = vazio(1.5);
    sino(a, { inicio: 0, freq: 880, dur: 0.6, ganho: 0.7, parciais: [1, 2, 3.01], queda: 0.16 });
    sino(a, { inicio: 0.14, freq: 1108.73, dur: 0.6, ganho: 0.78, parciais: [1, 2, 3.01], queda: 0.18 });
    sino(a, { inicio: 0.28, freq: 1318.51, dur: 1.1, ganho: 0.9, parciais: [1, 2, 3.01], queda: 0.36 });
    return a;
  },
};

for (const [nome, fazer] of Object.entries(SONS)) {
  const buf = paraWav(fazer());
  const caminho = join("public", "sounds", `${nome}.wav`);
  writeFileSync(caminho, buf);
  console.log(`  ${caminho}  ${(buf.length / 1024).toFixed(1)} kB  ${(buf.length - 44) / 2 / TAXA}s`);
}
console.log("\nSons gerados. Nenhum arquivo de terceiro: tudo seno e ruído.");
