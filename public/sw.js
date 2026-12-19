// Service worker do AXO CRM.
//
// Faz duas coisas, e de propósito só duas:
//
// 1. Recebe o aviso de venda e mostra a notificação no aparelho.
// 2. Leva para o CRM quando a pessoa toca no aviso, reaproveitando a aba que
//    já estiver aberta em vez de abrir outra.
//
// O que ele NÃO faz é cache. Um CRM que mostra venda de ontem porque o service
// worker serviu a tela do cache é pior do que um CRM que não abre: o número
// errado não se anuncia. Então nada de `fetch` interceptado aqui — o navegador
// busca tudo da rede como sempre, e a instalação serve só para o aparelho
// poder receber push e abrir em tela cheia.

self.addEventListener("install", () => {
  // Assume o controle sem esperar a aba antiga fechar: o push só chega em
  // service worker ativo, e esperar significaria "instalei mas não recebo".
  self.skipWaiting();
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(self.clients.claim());
});

self.addEventListener("push", (evento) => {
  // Push sem corpo (ou com corpo que não é o nosso JSON) ainda vale como
  // aviso: melhor uma notificação genérica do que silêncio.
  let dados = { titulo: "AXO CRM", texto: "Venda nova.", url: "/" };
  try {
    if (evento.data) dados = { ...dados, ...evento.data.json() };
  } catch {
    try { dados.texto = evento.data.text() || dados.texto; } catch { /* fica o padrão */ }
  }

  evento.waitUntil(self.registration.showNotification(dados.titulo, {
    body: dados.texto,
    icon: "/icone-192.png",
    // O badge é monocromático no Android (vira silhueta): o "Λ" cheio é o
    // que sobrevive a isso; o lockup viraria uma mancha.
    badge: "/icone-aviso.png",
    // Mesma tag substitui o aviso anterior em vez de empilhar: três vendas em
    // um minuto não devem virar três linhas na bandeja. Quem manda escolhe a
    // tag (`nexo-venda-<id da venda>`, uma por venda); o PADRÃO daqui tem de
    // ser ÚNICO, e não a palavra fixa que era antes: `renotify` é o que faz a
    // substituição alertar de novo, e o iOS o IGNORA — duas vendas que caíssem
    // na mesma tag chegariam, a segunda, sem som e sem vibrar.
    tag: dados.tag || `nexo-venda-${Date.now()}`,
    renotify: true,
    // Explícito porque é o campo que decide som e vibração: `silent: true`
    // entrega calado, de propósito, e isso nunca é o que uma venda quer.
    silent: false,
    // Vibração curta-pausa-curta. No celular é o que diferencia "entrou
    // dinheiro" de qualquer outro aviso, sem precisar olhar.
    vibrate: [90, 50, 90],
    timestamp: Date.now(),
    data: { url: dados.url || "/" },
  }));
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const destino = new URL((evento.notification.data && evento.notification.data.url) || "/", self.location.origin);

  evento.waitUntil((async () => {
    const abas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // Aba do CRM já aberta: foca e navega nela. Abrir outra deixaria o CRM
    // duplicado, e são duas buscas automáticas gastando leitura no banco.
    for (const aba of abas) {
      if (new URL(aba.url).origin === self.location.origin) {
        await aba.focus();
        if ("navigate" in aba && aba.url !== destino.href) { try { await aba.navigate(destino.href); } catch { /* foco já resolve */ } }
        return;
      }
    }
    await self.clients.openWindow(destino.href);
  })());
});
