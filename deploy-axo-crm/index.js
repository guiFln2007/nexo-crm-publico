/* AXO CRM — o endereço novo do CRM.

   Este worker não tem lógica: repassa todo pedido ao `nexo-crm` por service
   binding, sem sair pela rede. Lá estão o D1, o KV, os segredos e os crons, e
   lá o pedido chega com este host na URL, que é o `APP_PUBLIC_HOST`.

   Por que não um worker novo com tudo copiado: os segredos de produção não
   saem da Cloudflare, e copiar do .dev.vars sem prova de que batem arriscava
   quebrar o push (VAPID) ou a fila de vendas (RELAY_TOKEN) sem erro nenhum.

   Deploy: npx wrangler deploy --config deploy-axo-crm/wrangler.json */
export default {
  fetch(req, env) {
    return env.CRM.fetch(req);
  },
};
