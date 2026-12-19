// Transforma a configuração que o build gera na configuração de publicar.
//
// Por que não escrever uma config à mão na raiz do projeto: o `index.js` do
// build referencia os vizinhos por caminho relativo (`./ssr/...`, manifestos,
// BUILD_ID). Config na raiz sobe o worker, mas ele responde "Not found" em
// tudo, porque o roteador não acha o que precisa. Já aconteceu aqui.
//
// Então a regra é: o build manda no empacotamento, e este script só troca o
// que é de desenvolvimento pelo que é de produção.
//
//   npm run build && node scripts/preparar-deploy.mjs
//   npx wrangler deploy --config dist/server/wrangler.deploy.json
import { readFileSync, writeFileSync } from "node:fs";

const ORIGEM = new URL("../dist/server/wrangler.json", import.meta.url);
const DESTINO = new URL("../dist/server/wrangler.deploy.json", import.meta.url);

const D1_REAL = { binding: "DB", database_name: "nexo-crm", database_id: "2719d640-cef8-4a3f-b3a6-f291bb14f96e" };

/* A versão do que está sendo publicado. Entra DENTRO do envelope do worker, e
   é o que a faixa "Nova versão, toque para atualizar" compara. */
const VERSAO = new Date().toISOString();

/**
 * A GERAÇÃO, e a menor que ainda pode ficar no ar.
 *
 * O carimbo de tempo diz que MUDOU, não diz que o que mudou é grave. São duas
 * perguntas diferentes, e a segunda é a que decide se o CRM pode esperar a
 * pessoa tocar em "atualizar":
 *
 * - `GERACAO`  — sobe de um a cada deploy que vale a pena distinguir;
 * - `MINIMA`   — a menor geração que ainda serve. Quem está ABAIXO dela não
 *                vê faixa: o CRM se recarrega sozinho, no primeiro momento
 *                seguro (ver `components/nova-versao.tsx`).
 *
 * Deploy comum mexe só na `GERACAO`. Levantar a `MINIMA` é dizer "a versão
 * anterior está QUEBRADA e ninguém pode continuar nela" — foi o caso de 11/12,
 * com a grade da Agenda vazia para o SDR: o conserto estava no ar e quem
 * tinha a aba aberta seguia sem conseguir marcar call.
 *
 * A geração 2 é a primeira que SABE se atualizar sozinha. Quem está na 1 não
 * tem esse código rodando: para esses, a rede continua sendo a faixa e o
 * `no-cache` do HTML. Dessa aqui em diante, não depende mais de ninguém.
 */
const GERACAO = 2;

/* O ENDEREÇO (14/12/2026). O CRM passou a se chamar AXO CRM e a morar em
   ENDERECO. O worker continua sendo o `nexo-crm` (mesmo D1, KV, segredos e
   crons, sem copiar nada); o `axo-crm` é um worker fino, em
   `deploy-axo-crm/`, que repassa tudo pra cá por service binding.

   No host ANTIGO:
   - a API e o `/versao.json` continuam respondendo, com o pedido reescrito
     para o host novo. Aba aberta não quebra no meio de uma call, e o app
     mostra a faixa "o CRM mudou de endereço";
   - a NAVEGAÇÃO vira 301 para o mesmo caminho no endereço novo, mas só com o
     segredo `REDIRECIONAR_ANTIGO=1`. Ele é ligado na hora da troca, fora do
     horário de calls, sem deploy; desligar é apagar o segredo. */
const ENDERECO = "axo-crm.nexoborba.workers.dev";
const ANTIGOS = ["nexo-crm.nexoborba.workers.dev"];
const MINIMA = 2;

/**
 * O `scheduled` do worker/index.ts NÃO sobrevive ao build: o `dist/server/index.js`
 * que o vinext gera exporta só o `fetch`. Resultado: os crons ficam registrados
 * na Cloudflare e disparam um handler que não existe — exatamente o que
 * aconteceu na virada, com os 4 crons criados e zero rodadas.
 *
 * Então o deploy sobe um envelope: reexporta o app e acrescenta o `scheduled`,
 * que chama a rota /api/cron do próprio worker com o token. É a mesma rota que
 * o agendador usava na máquina, então o caminho é um só.
 */
const ENVELOPE = `import app from "./index.js";

/* A versão publicada, cravada no momento do deploy. */
const VERSAO = ${JSON.stringify(VERSAO)};
const GERACAO = ${GERACAO};
const MINIMA = ${MINIMA};
const ENDERECO = ${JSON.stringify(ENDERECO)};
const ANTIGOS = ${JSON.stringify(ANTIGOS)};

function noEnderecoNovo(req, env) {
  const u = new URL(req.url);
  /* Só reescreve depois que o APP_PUBLIC_HOST aponta para o endereço novo:
     antes disso o host antigo ainda é o publicado e responde como sempre. */
  if (env.APP_PUBLIC_HOST !== ENDERECO) return { req, antigo: false };
  const host = u.hostname.replace(/\\.+$/, "").toLowerCase();
  if (!ANTIGOS.includes(host)) return { req, antigo: false };
  const velho = u.origin;
  u.hostname = ENDERECO;
  const h = new Headers(req.headers);
  /* \`verifyOrigin\` compara a Origin com a URL do pedido: as duas andam juntas. */
  if (h.get("origin") === velho) h.set("origin", u.origin);
  /* E o Host: é por ele, e não pela URL, que o worker decide o que um host
     externo pode ver (\`bloqueadoNaInternet\`). Sem isto, em 14/12 o host
     antigo respondeu 404 em tudo por 40 segundos. */
  h.set("host", ENDERECO);
  return { req: new Request(u.toString(), new Request(req, { headers: h })), antigo: true, url: u };
}

export default {
  async fetch(original, env, ctx) {
    const { req, antigo, url } = noEnderecoNovo(original, env);
    if (antigo && env.REDIRECIONAR_ANTIGO === "1" && (req.method === "GET" || req.method === "HEAD")) {
      const modo = req.headers.get("sec-fetch-mode");
      const pagina = modo ? modo === "navigate" : (req.headers.get("accept") || "").includes("text/html");
      if (pagina) return Response.redirect(url.toString(), 301);
    }
    /* /versao.json é respondido AQUI, antes do app.
       Não dá para deixá-lo como arquivo em dist/client: o worker atende tudo
       o que não é asset com hash no nome, e o Next devolvia o 404 dele. Aqui a
       resposta é uma linha — não toca o D1 e não acorda o React. */
    if (new URL(req.url).pathname === "/versao.json") {
      return Response.json({ versao: VERSAO, geracao: GERACAO, minima: MINIMA, endereco: ENDERECO }, { headers: { "Cache-Control": "no-store" } });
    }

    const r = await app.fetch(req, env, ctx);

    /* O DOCUMENTO HTML TEM DE REVALIDAR A CADA ABERTURA.
       E ele tem de ser carimbado AQUI: o HTML não é asset, sai do SSR, então
       o \`_headers\` do diretório de assets não o alcança (os chunks com hash
       continuam \`immutable\` por lá, e isso está certo). Tentar pela regra
       \`/*\` do \`_headers\` não muda nada na resposta do worker — conferido no
       ar, o HTML continuava vindo sem \`Cache-Control\`.

       Sem \`Cache-Control\` o WebKit guarda pela heurística dele. No iPhone com
       o CRM na tela de início isso CONGELA A VERSÃO: o HTML velho aponta para
       os chunks velhos, que seguem servidos porque o nome não mudou. Foi o que
       deixou um SDR preso na versão de 30/11, com os dois defeitos de marcar
       call pelo celular que já estavam corrigidos no ar. */
    const tipo = r.headers.get("content-type") || "";
    if (tipo.includes("text/html") && !r.headers.has("Cache-Control")) {
      const h = new Headers(r.headers);
      h.set("Cache-Control", "no-cache");
      return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
    }
    return r;
  },
  async scheduled(controller, env, ctx) {
    const host = env.APP_PUBLIC_HOST;
    const token = env.CRON_TOKEN;
    if (!host || !token) { console.error("cron sem APP_PUBLIC_HOST ou CRON_TOKEN"); return; }
    ctx.waitUntil((async () => {
      /* Chama o app direto, sem sair pela rede. Desde 14/12 o host público é
         o axo-crm, outro worker, e worker buscando outro worker pelo
         workers.dev é recusado pela Cloudflare (erro 1042). */
      const r = await app.fetch(new Request(\`https://\${host}/api/cron?cron=\${encodeURIComponent(controller.cron)}\`, {
        method: "POST",
        /* O Host vai explícito: Request montado à mão não tem, e sem ele a
           trava de host (worker/index.ts) responde 404 a tudo fora de /api/webhooks. */
        headers: { "x-nexo-cron-token": token, host },
      }), env, ctx);
      const texto = await r.text();
      // Rodada vazia do relay acontece a cada minuto: não polui o log.
      if (!texto.includes('"buscados":0')) console.log(controller.cron, r.status, texto.slice(0, 300));
    })());
  },
};
`;
writeFileSync(new URL("../dist/server/entry-nexo.js", import.meta.url), ENVELOPE, "utf8");

const c = JSON.parse(readFileSync(ORIGEM, "utf8"));
c.main = "entry-nexo.js";

c.name = "nexo-crm";
// O build aponta para um D1 de mentira (`site-creator-d1`, id só de zeros), que
// serve para o wrangler dev.
c.d1_databases = [D1_REAL];

// R2 não está habilitado na conta (erro 10042). Binding apontando para bucket
// que não existe derruba o deploy inteiro; sem ele, só anexo de arquivo para de
// funcionar.
delete c.r2_buckets;

// A virada já aconteceu: quem puxa a fila do relay é a Cloudflare, não mais a
// máquina. Então os crons são parte da configuração normal de publicar.
//
// Isto já mordeu: com `crons: []` aqui, qualquer deploy feito depois da virada
// desligava os quatro crons sem avisar, e o CRM parava de importar venda. Para
// desligar de propósito, use `scripts/virada-cloudflare.mjs --voltar`.
c.triggers = { crons: ["* * * * *", "*/2 * * * *", "*/15 * * * *", "0 9 * * *", "0 1 * * *"] };

c.observability = { enabled: true };

writeFileSync(DESTINO, JSON.stringify(c, null, 2), "utf8");
console.log(`config de deploy escrita: dist/server/wrangler.deploy.json`);
console.log(`  cache         HTML no-cache (no envelope), /_next/static immutable`);
console.log(`  versão        ${VERSAO} (em /versao.json)`);
console.log(`  geração       ${GERACAO}${MINIMA === GERACAO ? " · MÍNIMA OBRIGATÓRIA (quem está abaixo recarrega sozinho)" : ` · mínima ${MINIMA}`}`);
console.log(`  worker        ${c.name}`);
console.log(`  entrada       ${c.main} (envelope com o scheduled)`);
console.log(`  banco         ${D1_REAL.database_name}`);
console.log(`  assets        ${c.assets?.directory ?? "(nenhum)"}`);
console.log(`  crons         ${c.triggers.crons.length ? c.triggers.crons.join(", ") : "desligados"}`);
console.log(`  R2            ${c.r2_buckets ? "ligado" : "fora (não habilitado na conta)"}`);
