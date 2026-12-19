// A página pública de recrutamento de SDR e Closer.
//
// Sem login. O visual é o da `/aplicacao`: o <style> dela é copiado para cá no
// servidor, então mexer no visual de uma muda as duas. As perguntas vêm de
// `lib/vagas.ts`, a mesma lista que valida o envio em `/api/vagas`.
import pagina from "@/lib/vagas-pagina.html?raw";
import aplicacao from "@/lib/aplicacao-pagina.html?raw";
import { PERGUNTAS_DAS_VAGAS } from "@/lib/vagas";

export const dynamic = "force-dynamic";

const ESTILO = (aplicacao.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "").replace(/<\//g, "<\\/");
// `<` escapado: texto de pergunta com "</script>" não fecha a tag.
const PERGUNTAS = JSON.stringify(PERGUNTAS_DAS_VAGAS).replace(/</g, "\\u003c");
const HTML = pagina.replace("/*__ESTILO__*/", () => ESTILO).replace("/*__PERGUNTAS__*/[]", () => PERGUNTAS);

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
