// Quanto o aviso de venda realmente ENCHE o alto-falante.
//
// Som de aviso não se mede pelo pico: todo WAV normalizado tem pico 0,89 aqui.
// O que decide se a pessoa ouve o celular no bolso é a ENERGIA — o RMS — e
// onde ela está no espectro. O alto-falante de celular não reproduz grave: um
// som com a energia toda abaixo de 500 Hz some, e um com energia entre 2 e
// 6 kHz atravessa a sala.
//
// Então aqui saem três números por arquivo: o RMS geral (o quanto soa alto), o
// RMS por banda (onde está a energia) e o pico (se está limpo ou estourando).
//
//   node scripts/medir-som.mjs
//   node scripts/medir-som.mjs venda-forte
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const PASTA = join("public", "sounds");

/** Lê um WAV PCM 16 bits mono e devolve as amostras em -1..1. */
function lerWav(caminho) {
  const b = readFileSync(caminho);
  const taxa = b.readUInt32LE(24);
  // O bloco `data` nem sempre começa em 44: alguns escritores põem `LIST`
  // antes. Procura o pedaço pelo nome em vez de confiar no deslocamento.
  let i = 12;
  while (i < b.length - 8) {
    const nome = b.toString("ascii", i, i + 4);
    const tam = b.readUInt32LE(i + 4);
    if (nome === "data") {
      const n = Math.floor(tam / 2);
      const a = new Float64Array(n);
      for (let k = 0; k < n; k += 1) a[k] = b.readInt16LE(i + 8 + k * 2) / 32768;
      return { taxa, a };
    }
    i += 8 + tam + (tam % 2);
  }
  throw new Error("WAV sem bloco data: " + caminho);
}

const rms = (a, de = 0, ate = a.length) => {
  let s = 0;
  for (let i = de; i < ate; i += 1) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, ate - de));
};

/* Passa-banda simples, de dois polos em cascata: um passa-alta seguido de um
   passa-baixa. Não é cirúrgico, e não precisa ser — a pergunta aqui é "tem
   energia nesta região?", não "qual é a curva exata". */
function banda(a, taxa, baixo, alto) {
  const ka = Math.exp(-2 * Math.PI * baixo / taxa);
  const kb = 1 - Math.exp(-2 * Math.PI * alto / taxa);
  const out = new Float64Array(a.length);
  let hp = 0, ultimo = 0, lp = 0;
  for (let i = 0; i < a.length; i += 1) {
    hp = ka * (hp + a[i] - ultimo);   // passa-alta
    ultimo = a[i];
    lp += (hp - lp) * kb;             // passa-baixa
    out[i] = lp;
  }
  return out;
}

const BANDAS = [
  ["grave   <250Hz", 20, 250],
  ["corpo  250-800", 250, 800],
  ["médio  0,8-2k ", 800, 2000],
  ["brilho   2-6k ", 2000, 6000],
  ["ar      6-11k ", 6000, 11000],
];

const alvo = process.argv[2];
const arquivos = readdirSync(PASTA).filter((f) => f.endsWith(".wav") && (!alvo || f.startsWith(alvo)));

for (const f of arquivos.sort()) {
  const { taxa, a } = lerWav(join(PASTA, f));
  let pico = 0;
  for (const v of a) pico = Math.max(pico, Math.abs(v));
  const geral = rms(a);
  /* O RMS da parte que soa, e não do arquivo inteiro: um som de 1,3 s com
     0,4 s de silêncio no fim parece mais fraco do que é. "Soa" aqui é o
     trecho até a energia cair a 1% do pico. */
  let fim = a.length - 1;
  while (fim > 0 && Math.abs(a[fim]) < pico * 0.01) fim -= 1;
  const soando = rms(a, 0, fim + 1);

  const partes = BANDAS.map(([nome, b1, b2]) => {
    const r = rms(banda(a, taxa, b1, b2), 0, fim + 1);
    return `${nome} ${(r / soando * 100).toFixed(0).padStart(3)}%`;
  });

  console.log(
    `${f.replace(".wav", "").padEnd(14)} ` +
    `dur ${((fim + 1) / taxa).toFixed(2)}s  pico ${pico.toFixed(2)}  ` +
    `rms ${soando.toFixed(3)}  |  ${partes.join("  ")}`,
  );
}
