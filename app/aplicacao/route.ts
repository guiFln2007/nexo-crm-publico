// A página pública do formulário de aplicação do Projeto 0 aos 100k.
//
// Sem login: é a porta de entrada de lead. O HTML é o da página antiga
// (Netlify), com o envio trocado para `POST /api/aplicacao`; as perguntas
// entram aqui, no servidor, a partir de `lib/aplicacao.ts` — a mesma lista que
// valida o envio e calcula o score, então página e conta não se desencontram.
import pagina from "@/lib/aplicacao-pagina.html?raw";
import { perguntasPublicas } from "@/lib/aplicacao";

export const dynamic = "force-dynamic";

// `<` escapado: texto de pergunta com "</script>" não fecha a tag.
const PERGUNTAS = JSON.stringify(perguntasPublicas()).replace(/</g, "\\u003c");
const HTML = pagina.replace("/*__PERGUNTAS__*/[]", PERGUNTAS);

export function GET() {
  return new Response(HTML, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
}
