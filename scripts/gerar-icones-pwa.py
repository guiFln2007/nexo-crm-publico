# Os ícones do Nexo: a MARCA DE VERDADE, a mesma do menu lateral.
#
# O que havia aqui até 30/11 era um "N" maiúsculo desenhado com quatro linhas,
# que ninguém reconhecia: o logo do CRM é o **"n" minúsculo da Manrope
# ExtraBold, branco, num quadrado azul arredondado** (`.logo-mark`, em
# `app/globals.css`). Agora a letra vem da fonte de verdade — favicon, ícone do
# manifest e ícone do iPhone saem todos do mesmo glifo.
#
# Duas formas do mesmo desenho, e as duas precisam existir:
#
#   - no SVG a letra vira PATH, pelo `fontTools`. Num SVG com
#     `font-family: Manrope` o navegador precisaria TER a Manrope para desenhar
#     o favicon, e a aba abre antes de qualquer fonte da web carregar;
#   - nos PNG a letra é rasterizada pelo FreeType, que é o que o Pillow usa por
#     baixo. Achatar o contorno em polígonos à mão não serve: o "n" da Manrope
#     tem dois contornos, e juntar os dois com união ou com XOR acerta num
#     glifo e erra no outro. O FreeType aplica a regra de preenchimento certa.
#
#   pip install fonttools pillow
#   python scripts/gerar-icones-pwa.py
#
# A fonte não fica versionada: é baixada do repositório do Google Fonts (OFL)
# para `.sites-runtime/fontes/` e instanciada no peso 800, que é o do logo.
import json
import os
import subprocess
import sys
import time

from PIL import Image, ImageDraw, ImageFont
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

# --- a marca, exatamente como o CSS a define ------------------------------
# `.logo-mark` em `app/globals.css`: quadrado navy quase preto, brilho azul no
# canto e a letra em prateado metálico.
#
# Em 01/12 a marca passou do "n" minúsculo branco no quadrado azul claro para o
# "N" MAIÚSCULO prateado no navy da arte nova. O maiúsculo não é só gosto: num
# favicon de 16px o "n" minúsculo perde a diferença entre as duas pernas e vira
# um borrão, e o "N" guarda a diagonal, que é o que o olho reconhece.
GLIFO = "N"
NAVY = "#000817"
NAVY_RGB = (0, 8, 23, 255)
# O feixe de luz do canto superior esquerdo, o mesmo #0469d0 da arte.
LUZ = (4, 105, 208)
# Quanta luz chega no canto, de 0 a 1. Acima disso o quadrado deixa de ler como
# "quase preto" e o prateado da letra perde o contraste.
LUZ_FORCA = 0.52
# O prateado da letra: claro em cima, escurecendo para baixo, com um reflexo
# diagonal atravessando. São as cores medidas na arte.
PRATA_CLARA = (245, 245, 245)
PRATA_ESCURA = (169, 173, 184)
RAIO_RELATIVO = 10 / 34  # o mesmo arredondamento do quadrado no menu

# Quanto da largura do ícone a letra ocupa. No menu ela é de 32px numa caixa de
# 34 e pode encostar, porque ali ninguém recorta nada. Num ícone de app o
# sistema ainda vai mascarar: encostar é perder a ponta da letra.
LARGURA_DA_LETRA = 0.50
# O ícone "maskable" do Android é recortado num círculo: o que importa tem de
# caber nos 80% centrais. A letra encolhe, o fundo vai até a borda.
ENCOLHE_MASKABLE = 0.72

PASTA_FONTE = os.path.join(".sites-runtime", "fontes")
VARIAVEL = os.path.join(PASTA_FONTE, "Manrope.ttf")
PESO800 = os.path.join(PASTA_FONTE, "Manrope-ExtraBold.ttf")
URL = "https://raw.githubusercontent.com/google/fonts/main/ofl/manrope/Manrope%5Bwght%5D.ttf"
SUPER = 8  # desenha grande e reduz: é o antialiasing do pobre, e funciona


def garantir_fonte() -> str:
    """A Manrope no peso 800, baixando e instanciando se precisar."""
    if os.path.exists(PESO800):
        return PESO800
    os.makedirs(PASTA_FONTE, exist_ok=True)
    if not os.path.exists(VARIAVEL) or os.path.getsize(VARIAVEL) < 10_000:
        print("baixando a Manrope do Google Fonts…")
        subprocess.run(["curl", "-sL", "-o", VARIAVEL, URL], check=False)
        if not os.path.exists(VARIAVEL) or os.path.getsize(VARIAVEL) < 10_000:
            sys.exit(
                "não consegui baixar a Manrope. Com rede, rode de novo; sem rede,\n"
                f"ponha o arquivo à mão em {VARIAVEL} — é o Manrope[wght].ttf do\n"
                "repositório google/fonts, licença OFL."
            )
    # O arquivo do Google é VARIÁVEL (eixo wght de 200 a 800). O logo usa 800.
    instantiateVariableFont(TTFont(VARIAVEL), {"wght": 800}).save(PESO800)
    print(f"Manrope instanciada no peso 800: {PESO800}")
    return PESO800


def contorno_da_letra():
    """O path SVG da letra da marca e o seu bbox na unidade da fonte."""
    fonte = TTFont(garantir_fonte())
    glifos = fonte.getGlyphSet()
    nome = fonte.getBestCmap()[ord(GLIFO)]

    limites = BoundsPen(glifos)
    glifos[nome].draw(limites)
    x0, y0, x1, y1 = limites.bounds

    caneta = SVGPathPen(glifos)
    glifos[nome].draw(caneta)
    return caneta.getCommands(), (x0, y0, x1 - x0, y1 - y0)


def svg(lado: int = 64) -> str:
    """O favicon vetorial. O desenho é o desenho, não depende de fonte."""
    d, (x0, y0, largura, altura) = contorno_da_letra()
    escala = (lado * LARGURA_DA_LETRA) / largura
    # O eixo Y da fonte cresce para cima e o do SVG para baixo: daí o
    # `scale(e, -e)`. O deslocamento centra o bbox do glifo no quadrado.
    tx = (lado - largura * escala) / 2 - x0 * escala
    ty = (lado + altura * escala) / 2 + y0 * escala
    raio = round(lado * RAIO_RELATIVO, 2)
    luz = "rgb(%d,%d,%d)" % LUZ
    clara = "rgb(%d,%d,%d)" % PRATA_CLARA
    escura = "rgb(%d,%d,%d)" % PRATA_ESCURA
    # O degradê do prateado é vertical, com uma parada clara no meio: é ela que
    # faz o reflexo. Dois `stop` no mesmo ponto dariam uma faixa dura.
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {lado} {lado}" '
        f'width="{lado}" height="{lado}" role="img" aria-label="Nexo CRM">'
        f'<defs>'
        f'<radialGradient id="luz" cx="0" cy="0" r="1">'
        f'<stop offset="0" stop-color="{luz}" stop-opacity="{LUZ_FORCA}"/>'
        f'<stop offset="1" stop-color="{luz}" stop-opacity="0"/>'
        f'</radialGradient>'
        f'<linearGradient id="prata" x1="0" y1="0" x2="0.35" y2="1">'
        f'<stop offset="0" stop-color="{clara}"/>'
        f'<stop offset="0.46" stop-color="#ffffff"/>'
        f'<stop offset="0.58" stop-color="{clara}"/>'
        f'<stop offset="1" stop-color="{escura}"/>'
        f'</linearGradient>'
        f'</defs>'
        f'<rect width="{lado}" height="{lado}" rx="{raio}" fill="{NAVY}"/>'
        f'<rect width="{lado}" height="{lado}" rx="{raio}" fill="url(#luz)"/>'
        f'<path transform="translate({tx:.3f} {ty:.3f}) scale({escala:.6f} {-escala:.6f})" '
        f'd="{d}" fill="url(#prata)"/></svg>'
    )


def fundo_navy(lado: int) -> Image.Image:
    """
    O quadrado navy com o feixe de luz azul no canto superior esquerdo.

    O gradiente é calculado numa imagem PEQUENA e ampliado: o cálculo por pixel
    num ícone de 512 vezes o supersampling seriam dezesseis milhões de contas
    em Python puro, e ampliar um radial suave com LANCZOS não deixa degrau.
    """
    base = 96
    luz = Image.new("RGB", (base, base), NAVY_RGB[:3])
    pix = luz.load()
    alcance = base * 1.15  # até onde a luz chega, contada do canto
    for y in range(base):
        for x in range(base):
            dist = (x * x + y * y) ** 0.5
            f = max(0.0, 1.0 - dist / alcance) ** 2 * LUZ_FORCA
            pix[x, y] = (
                round(NAVY_RGB[0] + (LUZ[0] - NAVY_RGB[0]) * f),
                round(NAVY_RGB[1] + (LUZ[1] - NAVY_RGB[1]) * f),
                round(NAVY_RGB[2] + (LUZ[2] - NAVY_RGB[2]) * f),
            )
    return luz.resize((lado, lado), Image.LANCZOS).convert("RGBA")


def tinta_prateada(lado: int) -> Image.Image:
    """
    O degradê prateado da letra: claro em cima, escuro embaixo, com um reflexo
    diagonal atravessando. Vai no `paste` com a máscara da letra, então ele
    aparece SÓ dentro do glifo.
    """
    tinta = Image.new("RGB", (lado, lado))
    pix = tinta.load()
    for y in range(lado):
        v = y / max(1, lado - 1)
        for x in range(lado):
            # A diagonal do reflexo: uma faixa clara que cruza a letra.
            diag = (x / max(1, lado - 1)) * 0.35 + v
            brilho = max(0.0, 1.0 - abs(diag - 0.52) / 0.16)
            cor = [
                PRATA_CLARA[i] + (PRATA_ESCURA[i] - PRATA_CLARA[i]) * v
                for i in range(3)
            ]
            pix[x, y] = tuple(round(min(255, c + (255 - c) * brilho)) for c in cor)
    return tinta.convert("RGBA")


def letra_branca(lado: int, alvo_largura: float) -> Image.Image:
    """
    O 'n' rasterizado em branco sobre transparente, com a largura pedida e
    centrado no quadrado.

    O tamanho em pontos é achado por regra de três e conferido: o bbox do
    glifo não é o bbox da caixa de texto, e pedir "fonte de N pixels" dá uma
    letra de altura diferente em cada peso.
    """
    caminho = garantir_fonte()
    fonte = ImageFont.truetype(caminho, 100)
    medida = Image.new("L", (1, 1))
    caixa = ImageDraw.Draw(medida).textbbox((0, 0), GLIFO, font=fonte)
    largura100 = caixa[2] - caixa[0]
    pontos = max(1, round(100 * alvo_largura / largura100))

    fonte = ImageFont.truetype(caminho, pontos)
    img = Image.new("L", (lado, lado), 0)
    d = ImageDraw.Draw(img)
    # Desenha na origem, mede onde a tinta caiu de verdade e recentra. É o
    # único jeito de o glifo ficar no meio óptico: a caixa de texto carrega
    # ascendente e descendente que o "n" não usa.
    x0, y0, x1, y1 = d.textbbox((0, 0), GLIFO, font=fonte)
    d.text(((lado - (x1 - x0)) / 2 - x0, (lado - (y1 - y0)) / 2 - y0), GLIFO, fill=255, font=fonte)
    return img


def desenhar(tamanho: int, modo: str) -> Image.Image:
    """
    Um PNG do ícone.

    `modo` decide o fundo, e é a diferença que faz o ícone não aparecer com
    borda branca nem com retângulo preto:

      arredondado  o quadrado da marca, cantos vazados (manifest "any")
      cheio        o quadrado inteiro, sem transparência nenhuma — é o que o
                   iPhone exige: ele NÃO respeita alfa no apple-touch-icon,
                   pinta preto onde houver, e depois aplica a máscara dele
      maskable     fundo cheio e letra menor, para o recorte do Android
    """
    lado = tamanho * SUPER
    fundo = fundo_navy(lado)
    if modo == "arredondado":
        # Cantos vazados: o fundo com luz entra pela máscara do quadrado
        # arredondado, e não como retângulo inteiro.
        img = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
        canto = Image.new("L", (lado, lado), 0)
        ImageDraw.Draw(canto).rounded_rectangle(
            [0, 0, lado - 1, lado - 1], radius=int(lado * RAIO_RELATIVO), fill=255
        )
        img.paste(fundo, mask=canto)
    else:
        img = fundo.copy()

    recuo = ENCOLHE_MASKABLE if modo == "maskable" else 1.0
    mascara = letra_branca(lado, lado * LARGURA_DA_LETRA * recuo)
    img.paste(tinta_prateada(lado), mask=mascara)

    img = img.resize((tamanho, tamanho), Image.LANCZOS)
    if modo != "arredondado":
        # Sem canal alfa nenhum: é isto que mata a borda branca do iPhone.
        achatada = Image.new("RGB", img.size, NAVY_RGB[:3])
        achatada.paste(img, mask=img.split()[3])
        img = achatada
    return img


SAIDAS = [
    (192, "icone-192.png", "arredondado"),
    (512, "icone-512.png", "arredondado"),
    (512, "icone-512-maskable.png", "maskable"),
    (180, "apple-touch-icon.png", "cheio"),
]

if __name__ == "__main__":
    with open("public/favicon.svg", "w", encoding="utf-8", newline="\n") as f:
        f.write(svg())
    print("public/favicon.svg")

    for tamanho, nome, modo in SAIDAS:
        img = desenhar(tamanho, modo)
        img.save(f"public/{nome}", optimize=True)
        print(f"public/{nome}  {modo}  {img.mode}")

    # O .ico ainda importa: é o que o Chrome pede em `/favicon.ico` sozinho,
    # sem olhar o HTML, e o que o Windows usa no atalho da área de trabalho.
    # Três tamanhos no mesmo arquivo — a aba usa 16, a barra de favoritos 32.
    desenhar(256, "arredondado").save("public/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    print("public/favicon.ico  16/32/48")

    # --- a versão, escrita nos DOIS lugares que a citam --------------------
    #
    # Navegador guarda favicon por semanas e ignora troca de arquivo: o que
    # fura o cache é o endereço mudar. Daí o `?v=`. E ele precisa aparecer
    # igual no `<link>` do HTML e no manifest, senão o Android baixa o ícone
    # velho pelo manifest enquanto a aba mostra o novo.
    #
    # Por isso o manifest é GERADO aqui, e não editado à mão: eram dois
    # arquivos para lembrar de mexer a cada troca de marca, e o segundo sempre
    # fica para trás.
    versao = os.environ.get("ICONE_V") or time.strftime("%Y%m%d")

    with open("lib/icones.ts", "w", encoding="utf-8", newline="\n") as f:
        f.write(
            "// GERADO por scripts/gerar-icones-pwa.py. Não editar à mão.\n"
            "//\n"
            "// A versão dos ícones, que vira o `?v=` de todo link de ícone do CRM.\n"
            "// Trocar a marca é rodar o script: ele redesenha os PNG, reescreve o\n"
            "// manifest e sobe este número, e os três sobem juntos.\n"
            f'export const ICONE_V = "{versao}";\n'
        )
    print(f"lib/icones.ts  ICONE_V={versao}")

    v = f"?v={versao}"
    manifest = {
        "name": "Nexo CRM",
        "short_name": "Nexo",
        "description": "Seu relacionamento, suas vendas e seu financeiro. Tudo conectado em um só lugar.",
        "id": "/",
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "orientation": "portrait-primary",
        # O fundo da splash e a cor da barra continuam sendo o FUNDO DO CRM, e
        # não o azul do logo: o app é escuro, e abrir numa tela azul clara para
        # escurecer meio segundo depois é um flash a cada abertura.
        "background_color": "#000817",
        "theme_color": "#000817",
        "lang": "pt-BR",
        "dir": "ltr",
        "categories": ["business", "productivity"],
        "icons": [
            {"src": f"/icone-192.png{v}", "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": f"/icone-512.png{v}", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            {"src": f"/icone-512-maskable.png{v}", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
        ],
        "shortcuts": [
            {"name": "Pipeline", "url": "/?tela=pipeline"},
            {"name": "Compradores", "url": "/?tela=compradores"},
            {"name": "Métricas", "url": "/?tela=metricas"},
        ],
    }
    with open("public/manifest.webmanifest", "w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"public/manifest.webmanifest  v={versao}")
