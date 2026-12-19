# Integrações

Duas coisas diferentes entram no CRM por caminhos diferentes, e vale entender a
separação antes de mexer:

- **Venda** vai para tabelas normalizadas no D1 (`sales`, `buyers`, `installments`,
  `products`). Volume alto, consulta por filtro, agregação em SQL.
- **Conversa** vai para o documento versionado do workspace (`crm_workspaces`), junto
  com os cards do Kanban. É o mesmo lugar onde o CRM já guardava contato e
  oportunidade.

Venda de mentoria aparece nos dois: o dinheiro fica nas tabelas, e o pipeline recebe
um card ligado a ela por `sales.deal_id`.

## Mapa dos arquivos

```
lib/d1.ts                      acesso ao D1 com a checagem num lugar só
lib/auth.ts                    login próprio, sessão, convite, auditoria
lib/compradores.ts             consulta da base de compradores
lib/integracoes/
  tipos.ts                     a forma única de uma venda + normalizadores
  classificacao.json           lista de produtos aprovada, com a linha de cada um
  cakto.ts                     API pública + assinatura do webhook da Cakto
  tmb.ts                       API + webhooks de Vendas e Financeiro da TMB
  meta.ts                      Instagram Direct e WhatsApp Cloud API
  csv.ts                       leitura de planilha (plataforma sem API)
  gravar.ts                    gravação idempotente e unificação de comprador
  sincronizar.ts               orquestra a importação por plataforma
  processar.ts                 um evento de webhook, venha de onde vier
  pipeline.ts                  venda de mentoria -> card no Kanban
  relay.ts                     busca no relay da Vercel e confirma
  cron.ts                      as rotinas automáticas
  fontes.ts                    saúde de cada fonte, para a tela Integrações
```

## Entrada de evento

```
plataforma -> relay na Vercel -> (o CRM busca a cada minuto) -> processar
plataforma -> /api/webhooks/<nome> -------------------------> processar
```

O relay existe porque o CRM roda na máquina local e as plataformas precisam de um
endereço público fixo. O endpoint direto continua valendo para teste e para quem
entregar direto pelo túnel.

`<nome>` é `cakto`, `tmb`, `zuptos` ou `meta`. Cada um valida a assinatura do seu
jeito:

| Plataforma | Como autentica | Cabeçalho |
|---|---|---|
| Cakto | HMAC-SHA256 de `{timestamp}.{corpo cru}`, janela de 5 min | `x-cakto-signature` + `x-cakto-timestamp` |
| TMB | token que você define no painel dela | `x-nexo-tmb-token` |
| Zuptos | token que você define no painel dela | `x-nexo-zuptos-token` |
| Meta | HMAC-SHA256 do corpo cru | `x-hub-signature-256` |

O corpo é sempre lido cru: reserializar o JSON invalida o HMAC.

Assinatura inválida é recusada com 401 e registrada em `webhook_events`. Evento
válido que falha ao processar responde 200 de propósito — a Cakto não reenvia em
não-2xx e a Meta reenvia demais; quem conserta é a reconciliação diária.

## Deduplicação

- **Venda**: `webhook_events(platform, external_event_id)` é único. O `INSERT` que
  falha por chave repetida *é* a deduplicação. Além disso, `sales(platform, order_id)`
  também é único, então rodar a importação duas vezes não duplica nada.
- **Conversa**: o documento guarda `inboundIds` com `operação:canal:eventId`. O
  eventId é o hash do `mid` (Instagram) ou do `wamid` (WhatsApp).

## Escopo: o que entra e o que não entra

`lib/integracoes/classificacao.json` é a lista aprovada. Produto que está nela recebe
a linha dele; produto novo entra como `A_CLASSIFICAR` e aparece em
Administração → Vendas e plataformas, esperando decisão. **Venda de produto fora de
`IMPORT_LINES` não é gravada** — nem a venda, nem o comprador. Reclassificar um
produto para fora apaga as vendas dele e os compradores que ficarem sem compra.

A regra da mentoria nas duas plataformas:

- **TMB** — toda venda é mentoria. A plataforma só é usada para o boleto parcelado.
- **Cakto** — só é mentoria o produto classificado na linha Mentoria. Os outros
  produtos (low ticket) ficam só na base de Compradores.

## Dinheiro: as quatro parcelas do bruto

Na Cakto, `bruto − taxa − coprodutor − juro do parcelamento = sua parte`. O juro que o
comprador paga para parcelar fica com a plataforma: sai do bruto sem passar por você.
A API nomeia a comissão de `commissionValue` e o webhook de `totalAmount` — ler só um
dos dois grava líquido zero (foi um bug real, tem teste cobrindo).

Na TMB não há divisão de coprodução exposta pela API: tudo é dele. `taxa_administracao`
vem em percentual, não em reais.

## Parcelas

A API da TMB não devolve o cronograma. O que entra na importação é derivado do pedido
(entrada + N parcelas no melhor dia) e fica marcado `estimated = 1`. O webhook
Financeiro confirma parcela a parcela com `estimated = 0`, e **uma parcela confirmada
nunca é sobrescrita por uma derivada** — senão a reconciliação apagaria o pagamento
real.

## Rotinas

| Cron | O que faz |
|---|---|
| `* * * * *` | busca no relay o que chegou e confirma |
| `*/15 * * * *` | varre Cakto e TMB por API, últimas 48h |
| `0 9 * * *` | reconcilia os últimos 7 dias das duas plataformas (06:00 BRT) |

Trigger de cron só roda em Worker publicado. **Em `vite dev` a configuração existe mas
nada chama.** Por isso existe `scripts/agendador.mjs`:

```sh
node scripts/agendador.mjs
# ou, para sobreviver a reinício:
pm2 start scripts/agendador.mjs --name nexo-agendador --cwd <pasta do projeto>
```

Ele só chama o endpoint local; a lógica continua dentro do Worker.

## Painel de controle

- **Integrações** — saúde de cada fonte. "Sem sinal há mais de 24h" é o alerta que
  importa: webhook que parou de chegar não dá erro em lugar nenhum, só silencia.
- **Administração → Vendas e plataformas** — importar tudo, só produtos, só Cakto, só
  TMB, montar o pipeline de mentoria, reconciliar 7 dias. Mostra o resultado por
  plataforma e linha, os produtos a classificar e as últimas execuções.
- **Compradores** — base unificada por e-mail, telefone e documento, com LTV,
  recorrência, filtro "comprou X e não comprou Y" e passagem para o pipeline.

## Túnel

`worker/index.ts` bloqueia tudo que não seja `/api/webhooks/*` quando a requisição
chega por um host que não é a máquina local. O túnel publica a origem inteira, e a
origem inteira é o CRM com dado pessoal de cliente dentro — as plataformas só precisam
entregar evento. Para servir o CRM inteiro num host externo, declare-o em
`APP_PUBLIC_HOST`.
