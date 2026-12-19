import type { Metadata, Viewport } from "next";
import { ICONE_V } from "@/lib/icones";
import "./globals.css";
import "./orbital.css";
import "./growth.css";
import "./operations.css";
import "./engagement.css";
import "./success.css";
import "./overview.css";
import "./date-range.css";
import "./agenda.css";
import "./score.css";
import "./aviso-venda.css";
import "./modal.css";
import "./toque.css";
import "./calendario.css";
import "./desempenho.css";
import "./celular.css";
import "./celular-telas.css";
import "./avatar.css";
import "./esqueleto.css";
import "./animacao.css";
import "./menu.css";
import "./painel.css";
/* A marca (quadrado navy, "N" prateado) depois do globals, que é quem define
   o `.logo-mark` original. */
import "./marca.css";
/* A identidade AXO (Obsidian Chrome) entra DEPOIS de todos os arquivos de
   cor: o `orbital.css` redefine `.app` inteiro e venceria qualquer troca
   feita só no `globals.css`. Ela mexe em valor de token, nunca em altura. */
import "./axo.css";
/* Por último de propósito: ele corrige alturas e `padding` definidos nos
   arquivos de cima para devolver a área segura do iPhone (ilha, notch, barra
   de gestos). */
import "./area-segura.css";

export const metadata: Metadata = {
  title: "AXO CRM",
  description: "Seu relacionamento, suas vendas e seu financeiro. Tudo conectado em um só lugar.",
  // O manifesto é o que faz o CRM instalável no celular, e no iPhone instalar
  // é pré-requisito para a notificação funcionar.
  manifest: `/manifest.webmanifest?v=${ICONE_V}`,
  applicationName: "AXO CRM",
  /* Os ícones são o "n" do menu lateral, gerados por
     `scripts/gerar-icones-pwa.py` a partir do glifo da Manrope ExtraBold.
     O `?v=` fura o cache: navegador guarda favicon por semanas e não repara
     que o arquivo mudou, só que o endereço mudou.

     SÃO TRÊS ARQUIVOS, e cada um tem um dono:
       .svg  a aba do Chrome e do Firefox, que preferem vetor e ficam nítidos
             em qualquer zoom;
       .ico  o Chrome pede `/favicon.ico` no servidor por conta própria, sem
             ler o HTML, e o Windows usa este no atalho da área de trabalho;
       .png  o iPhone, que não aceita SVG nem ícone com transparência na Tela
             de Início — por isso o apple-touch-icon é opaco e quadrado, e
             quem arredonda é o próprio iOS. */
  icons: {
    icon: [
      { url: `/favicon.svg?v=${ICONE_V}`, type: "image/svg+xml" },
      { url: `/favicon.ico?v=${ICONE_V}`, sizes: "16x16 32x32 48x48", type: "image/x-icon" },
    ],
    shortcut: `/favicon.ico?v=${ICONE_V}`,
    apple: [{ url: `/apple-touch-icon.png?v=${ICONE_V}`, sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "AXO",
    // A barra de status fica por conta do app: com "default" o iPhone pinta
    // uma faixa branca em cima do azul do CRM.
    statusBarStyle: "black-translucent",
  },
  other: {
    // O Next emite só o `mobile-web-app-capable`, que é o nome atual. O iPhone
    // em iOS mais antigo ainda lê o nome com prefixo da Apple, e sem ele o
    // atalho da tela de início abre dentro do Safari, com barra de endereço.
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  /* O navy da arte nova, o mesmo `--bg` do CRM e o mesmo `theme_color` do
     manifest. Atrás da barra de status do iPhone instalado aparece ESTA cor:
     com ela diferente do fundo do app, a faixa do relógio ficava num tom e o
     cabeçalho logo abaixo em outro. */
  themeColor: "#000000",   // preto puro: o `--bg` da identidade AXO
  // `viewport-fit=cover` é o que deixa o CRM usar a tela inteira do iPhone;
  // sem ele sobra tarja preta embaixo quando instalado.
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
  // Travado em 1 por pedido dele, depois do zoom ao tocar no campo de login.
  // O que de fato conserta aquilo é a fonte de 16px do `celular.css`; isto é a
  // segunda tranca, e tem um preço: a pinça para aproximar a tabela de dinheiro
  // no celular vai junto. Para devolvê-la, suba este número de novo — a fonte
  // sozinha já segura o zoom ao focar.
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="antialiased">{children}</body>
    </html>
  );
}
