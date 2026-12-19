# Publicar o CRM na Cloudflare

O build local (`npm run build`) gera `dist/server/wrangler.json` com bindings de
desenvolvimento: um D1 de mentira (`site-creator-d1`, id só de zeros) e um bucket
R2 que não existe. Serve para `wrangler dev`, não para publicar.

`wrangler.deploy.json` é a configuração de verdade: o D1 `nexo-crm` da conta, o
worker `nexo-crm`, e os assets do `dist/client`.

    npm run build
    npx wrangler deploy --config wrangler.deploy.json

## Duas coisas de propósito

**Sem cron.** `triggers.crons` está vazio. Com cron ligado, o worker publicado
passa a puxar a fila do relay em paralelo com o CRM que roda na máquina, e os
dois disputam os mesmos eventos: metade das vendas cai de um lado, metade do
outro. Os crons entram junto com o apontamento do relay, numa decisão só.

**Sem R2.** `BUCKET` não está nos bindings porque R2 não está habilitado na
conta (erro 10042, habilitar passa pelo dashboard). Enquanto isso, anexo de
arquivo (`/api/files`, `/api/success/files`) não funciona no que está publicado.

## Segredos

Não vão no arquivo. Depois do primeiro deploy:

    node scripts/subir-segredos.mjs

Ele lê o `.dev.vars` e manda um a um com `wrangler secret put`. Nenhum valor
aparece na tela nem no log.
