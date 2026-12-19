# Gera public/sounds/venda.wav — o som que toca quando entra venda.
#
# É sintetizado aqui, e não baixado de um banco de sons, por dois motivos: o
# arquivo fica original (nada de licença de terceiro no produto) e fica leve,
# porque a gente escolhe a duração e a taxa de amostragem em vez de aceitar um
# WAV de 2 MB em 48 kHz estéreo.
#
# A forma é a de uma caixa registradora antiga: um "chunk" curto e abafado (a
# gaveta abrindo) e, logo depois, dois sinos metálicos curtos — o "ca-ching".
# Os parciais do sino são levemente desafinados de propósito: harmônico exato
# soa a sintetizador, sino de verdade é inarmônico.
#
#   python scripts/gerar-som-venda.py
import math
import random
import struct
import wave

TAXA = 22050          # metade de CD: sobra de qualidade para um som de 0,5s
DURACAO = 0.55
AMOSTRAS = int(TAXA * DURACAO)
random.seed(7)        # o arquivo gerado é sempre o mesmo


def envelope(t, inicio, ataque, queda):
    """Sobe rápido e cai exponencialmente. Fora da janela, silêncio."""
    if t < inicio:
        return 0.0
    d = t - inicio
    if d < ataque:
        return d / ataque
    return math.exp(-(d - ataque) / queda)


def sino(t, inicio, base, queda, ganho):
    """Parciais inarmônicos: 1 · 2,76 · 5,40, como uma barra metálica."""
    env = envelope(t, inicio, 0.002, queda)
    if env <= 0.0005:
        return 0.0
    v = (math.sin(2 * math.pi * base * (t - inicio))
         + 0.6 * math.sin(2 * math.pi * base * 2.76 * (t - inicio))
         + 0.25 * math.sin(2 * math.pi * base * 5.40 * (t - inicio)))
    return v * env * ganho


amostras = []
anterior = 0.0
for i in range(AMOSTRAS):
    t = i / TAXA

    # A gaveta: ruído curto passado por um filtro bem simples, para soar
    # abafado em vez de "chiado de rádio".
    ruido = random.uniform(-1, 1) * envelope(t, 0.0, 0.001, 0.025)
    anterior = anterior * 0.78 + ruido * 0.22
    chunk = anterior * 0.9

    # O "ca-ching": o segundo sino entra um pouco depois e mais agudo.
    v = chunk
    v += sino(t, 0.045, 1760.0, 0.090, 0.42)
    v += sino(t, 0.130, 2637.0, 0.150, 0.34)

    # Rampa final para o arquivo não terminar num corte seco (estalo).
    if t > DURACAO - 0.03:
        v *= (DURACAO - t) / 0.03

    amostras.append(max(-1.0, min(1.0, v)))

pico = max(abs(x) for x in amostras) or 1.0
alvo = 0.85 / pico
quadro = b"".join(struct.pack("<h", int(x * alvo * 32767)) for x in amostras)

with wave.open("public/sounds/venda.wav", "wb") as f:
    f.setnchannels(1)
    f.setsampwidth(2)
    f.setframerate(TAXA)
    f.writeframes(quadro)

print(f"public/sounds/venda.wav · {len(quadro) + 44} bytes · {DURACAO}s · {TAXA} Hz")
