# Os ícones do AXO CRM.
#
# A fonte é UMA: `escritorio/public/img/axo.png`, o lockup "ΛXO" em cromo
# (980x260). Tudo abaixo sai dele — nada é redesenhado à mão, que é como o
# ícone antigo e a marca da tela se separaram.
#
# DOIS DESENHOS, PELO TAMANHO (decisão dele em 14/12: "a logo, não só o Λ")
#
# O lockup é 3,8:1. Nos quadrados grandes (apple-touch 180, manifest 192 e
# 512, maskable) ele cabe e é ele que vai: é a logo que a equipe reconhece na
# tela de início. A 16 e 32px (aba do navegador, .ico) o lockup encolhe até
# uns 5px de altura e vira um risco cinza — medido no comparativo
# `--comparar`. Ali vai o "Λ" sozinho, recortado da MESMA arte, não
# redesenhado. É a quarta regra do DESIGN-AXO: legibilidade antes de estética.
# O badge da notificação também fica no Λ: o Android pinta ele monocromático
# em ~24px.
#
# Quatro coisas que, erradas, aparecem como "borda branca" ou "quadrado preto"
# na tela de início (as mesmas que o gerador antigo já tinha aprendido):
#
#   - o apple-touch-icon NÃO pode ter alfa. O iPhone não respeita
#     transparência ali: pinta PRETO onde houver. Ele sai achatado sobre o
#     preto da marca, que por sorte é o fundo que a identidade pede;
#   - o maskable sangra até a borda e o conteúdo fica nos ~60% centrais: o
#     Android recorta em círculo, e o que passar disso é cortado;
#   - o favicon .ico leva 16/32/48 no mesmo arquivo, porque o Windows e o
#     Chrome escolhem tamanhos diferentes;
#   - o `?v=` tem de mudar junto, senão o navegador serve o ícone velho por
#     semanas — ele nasce da data, então duas gerações no mesmo dia precisam
#     de `ICONE_V` na mão.
#
#   python scripts/gerar-icones-axo.py
import base64
import io
import json
import os
import time
from pathlib import Path

from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
LOGO = Path(os.environ.get("AXO_LOGO") or r"C:\Users\Pichau\Trabalho\escritorio\public\img\axo.png")
PUBLICO = RAIZ / "public"
VERSAO = os.environ.get("ICONE_V") or time.strftime("%Y%m%d") + "-axo"

PRETO = (0, 0, 0, 255)
# Onde o "Λ" termina sem levar junto a perna do "X". Medido na arte: os glifos
# se cruzam, então não dá para separar por coluna vazia.
FIM_DO_LAMBDA = 0.335


def fonte() -> Image.Image:
    if not LOGO.exists():
        raise SystemExit(f"logo não encontrado: {LOGO}\nUse AXO_LOGO=<caminho> se ele mudou de lugar.")
    return Image.open(LOGO).convert("RGBA")


def simbolo() -> Image.Image:
    """O "Λ" recortado do lockup, já sem margem sobrando."""
    src = fonte()
    g = src.crop((0, 0, int(src.width * FIM_DO_LAMBDA), src.height))
    return g.crop(g.getchannel("A").getbbox())


def lockup() -> Image.Image:
    src = fonte()
    return src.crop(src.getchannel("A").getbbox())


def quadrado(lado: int, margem: float, alfa: bool = True, arte=None) -> Image.Image:
    """A arte (o Λ, por padrão) centrada num quadrado preto, com a margem pedida."""
    g = (arte or simbolo)()
    util = int(lado * (1 - 2 * margem))
    r = min(util / g.width, util / g.height)
    g = g.resize((max(1, round(g.width * r)), max(1, round(g.height * r))), Image.LANCZOS)
    fundo = (0, 0, 0, 0) if alfa else PRETO
    tela = Image.new("RGBA", (lado, lado), fundo)
    if alfa:
        # Mesmo com alfa o quadrado é preto: a identidade é preta, e ícone
        # transparente num fundo claro mostraria cromo sobre branco, que some.
        tela.paste(PRETO, (0, 0, lado, lado))
    tela.alpha_composite(g, ((lado - g.width) // 2, (lado - g.height) // 2))
    return tela


def grava(img: Image.Image, nome: str, alfa: bool = True) -> None:
    caminho = PUBLICO / nome
    (img if alfa else img.convert("RGB")).save(caminho, "PNG")
    print(f"  {nome:34} {caminho.stat().st_size // 1024:>4} kB")


def main() -> None:
    PUBLICO.mkdir(parents=True, exist_ok=True)
    print(f"logo: {LOGO}")
    print(f"versão: {VERSAO}\n")

    grava(quadrado(192, 0.10, arte=lockup), "icone-192.png")
    grava(quadrado(512, 0.10, arte=lockup), "icone-512.png")
    # Maskable: o Android recorta em círculo de 80% do lado. 0,14 deixa as
    # quatro pontas do lockup dentro dele.
    grava(quadrado(512, 0.14, arte=lockup), "icone-512-maskable.png")
    # Apple: sem alfa, quadrado e opaco. Quem arredonda é o próprio iOS, com
    # canto de ~22%, então a margem lateral fica maior que no Android.
    grava(quadrado(180, 0.12, alfa=False, arte=lockup), "apple-touch-icon.png", alfa=False)
    # O ícone que o sw.js põe na notificação, e o badge (monocromático no
    # Android, então o Λ cheio é o que sobrevive).
    grava(quadrado(96, 0.14), "icone-aviso.png")

    ico = PUBLICO / "favicon.ico"
    base = quadrado(256, 0.12)
    base.save(ico, sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print(f"  {'favicon.ico':34} {ico.stat().st_size // 1024:>4} kB  (16/32/48/64/128/256)")

    # O SVG leva o PNG embutido: a arte é um degradê de cromo, não um contorno
    # que se possa transformar em `path` sem perder o metal.
    buf = io.BytesIO()
    quadrado(256, 0.12).save(buf, "PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">'
        '<rect width="256" height="256" fill="#000"/>'
        f'<image href="data:image/png;base64,{b64}" width="256" height="256"/></svg>'
    )
    (PUBLICO / "favicon.svg").write_text(svg, encoding="utf-8")
    print(f"  {'favicon.svg':34} {(PUBLICO / 'favicon.svg').stat().st_size // 1024:>4} kB")

    # O lockup inteiro, para o topo e o login — onde há espaço horizontal.
    src = fonte()
    # O "@" no nome vira 307 no servidor de assets, e o WebKit em tela 2x
    # escolhe justamente o 2x: a marca some e sobra o ícone de imagem quebrada.
    for altura, nome in ((64, "marca-axo.png"), (128, "marca-axo-2x.png")):
        r = altura / src.height
        m = src.resize((round(src.width * r), altura), Image.LANCZOS)
        grava(m, nome)

    manifest = {
        "name": "AXO CRM",
        "short_name": "AXO",
        "description": "Seu relacionamento, suas vendas e seu financeiro. Tudo conectado em um só lugar.",
        "id": "/",
        "start_url": "/",
        "scope": "/",
        "display": "standalone",
        "orientation": "portrait-primary",
        # Preto puro: é o `--bg` da identidade, e é o que o PWA mostra enquanto
        # abre. Qualquer outro tom pisca antes de a tela entrar.
        "background_color": "#000000",
        "theme_color": "#000000",
        "lang": "pt-BR",
        "dir": "ltr",
        "categories": ["business", "productivity"],
        "icons": [
            {"src": f"/icone-192.png?v={VERSAO}", "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": f"/icone-512.png?v={VERSAO}", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            {"src": f"/icone-512-maskable.png?v={VERSAO}", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
        ],
        "shortcuts": [
            {"name": "Pipeline", "url": "/?tela=pipeline"},
            {"name": "Compradores", "url": "/?tela=compradores"},
            {"name": "Métricas", "url": "/?tela=metricas"},
        ],
    }
    (PUBLICO / "manifest.webmanifest").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"  {'manifest.webmanifest':34}")

    alvo = RAIZ / "lib" / "icones.ts"
    alvo.write_text(
        "// Gerado por scripts/gerar-icones-axo.py. Não editar à mão.\n"
        "// A versão fura o cache do navegador, que guarda favicon por semanas.\n"
        f'export const ICONE_V = "{VERSAO}";\n',
        encoding="utf-8",
    )
    print(f"  {'lib/icones.ts':34} ICONE_V = {VERSAO}")


def comparar(saida: Path) -> None:
    """Folha lado a lado: lockup e Λ em 16, 32, 180 e 512, em tamanho real e
    ampliado (pixel duro) — é a prova de qual desenho vai em cada tamanho."""
    from PIL import ImageDraw
    tamanhos = (16, 32, 180, 512)
    linhas = (("lockup", lockup), ("Λ", simbolo))
    W, H = 1500, 2 * 560 + 40
    folha = Image.new("RGB", (W, H), (245, 245, 245))
    d = ImageDraw.Draw(folha)
    for i, (nome, arte) in enumerate(linhas):
        y0 = 20 + i * 560
        d.text((20, y0), f"{nome}: real | ampliado 8x (16 e 32)", fill=(0, 0, 0))
        x = 20
        for t in tamanhos:
            m = 0.10 if arte is lockup else 0.17
            ic = quadrado(t, m if t > 48 else 0.12, arte=arte).convert("RGB")
            folha.paste(ic, (x, y0 + 20))
            d.text((x, y0 + 24 + t), f"{t}px", fill=(0, 0, 0))
            if t <= 32:
                big = ic.resize((t * 8, t * 8), Image.NEAREST)
                folha.paste(big, (x, y0 + 60 + t))
                x += t * 8 + 30
            else:
                x += t + 30
    folha.save(saida)
    print(f"comparativo: {saida}")


if __name__ == "__main__":
    import sys
    if "--comparar" in sys.argv:
        comparar(Path(sys.argv[sys.argv.index("--comparar") + 1]))
    else:
        main()
