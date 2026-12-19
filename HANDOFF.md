# Nexo CRM (AXO CRM): handoff

CRM comercial da mentoria: pipeline de leads, agenda dos closers, calls,
métricas e desempenho da equipe, comissão, e as vendas que chegam sozinhas
das plataformas de pagamento. Em produção, com a equipe usando todo dia.

O `CLAUDE.md` é o manual longo, com cada armadilha que já custou caro. Este
arquivo é o mapa curto para começar.

## Arquitetura

```
navegador ──> axo-crm (Worker proxy, host canônico) ──service binding──> nexo-crm (Worker)
                                                                              │
plataformas ──> relay na Vercel (endereço fixo) <── busca a cada minuto ──────┤
                                                                              ├── D1 "nexo-crm"
                                                                              ├── Resend (e-mail)
                                                                              ├── Web Push (VAPID)
                                                                              └── área de membros (liberação da mentoria)
```

- **Stack:** Next.js App Router rodando no Cloudflare Workers via `vinext`
  (Vite), React 19, TypeScript. Sem servidor próprio.
- **`nexo-crm`**: o Worker de verdade. Tem o D1, os segredos e os crons.
- **`axo-crm`** (`deploy-axo-crm/`): proxy sem lógica, só repassa por service
  binding. Existe para o endereço novo sem copiar segredos. O host dele é o
  `APP_PUBLIC_HOST`.
- **D1**: o estado do CRM (leads, contatos, calls, tarefas, equipe) é UM
  documento JSON em `crm_workspaces` (linha `main`, ~0,5 MB) gravado com
  **revisão otimista**: toda escrita confere a revisão e refaz se perdeu a
  corrida. Vendas, compradores, contas, sessões, agenda, fila de e-mail e push
  ficam em tabelas próprias (`db/schema.ts`, `drizzle/`).
- **Comandos**: toda mudança no documento passa por `mutateState`
  (`lib/commands.ts`), função pura e testada. A tela manda `POST /api/crm`
  com `{type, payload, revision}`.

### Crons (`lib/integracoes/cron.ts`)

| cron | o que faz |
|---|---|
| `* * * * *` | puxa a fila do relay, rodízio, lembretes de call, fila de e-mail, liberações |
| `*/2 * * * *` | TMB: pedidos recentes |
| `*/15 * * * *` | busca rápida Cakto e TMB (rede de segurança do webhook) |
| `0 9 * * *` | reconciliação diária (últimos dias + estornos) |
| `0 1 * * *` | resumo das 22h (Brasília) |

### Integrações

- **Cakto**: webhook (via relay) e API (`lib/integracoes/cakto.ts`).
- **TMB**: API por sondagem e webhook (`tmb.ts`).
- **Zuptos e Kirvano**: webhook (`fontes.ts`, `kirvano.ts`).
- Toda venda passa por **um lugar só**, `upsertSale` (`gravar.ts`), que
  decide escopo (mentoria entra sempre; low ticket só como downsell de lead
  vivo), converte dólar e dispara os avisos.
- **Resend**: tudo que sai passa pela fila `email_fila` (`lib/email.ts`), com
  nova tentativa pelo cron.
- **Push**: `lib/push.ts`, VAPID e cifragem escritos à mão (sem `web-push`).
- **Liberação da mentoria**: venda aprovada de mentoria chama
  `MENTORIA_LIBERACAO_URL` e libera o aluno (`liberar-mentoria.ts`).
- **Formulários de lead**: `/aplicacao` (página pública do Projeto 0 aos 100k,
  anti-spam e limite por IP) e `POST /api/formulario` (páginas externas, com
  `FORM_TOKEN`). Os dois gravam por `lib/formulario-gravar.ts`.

## Rodar na máquina

```bash
npm install
cp .dev.vars.example .dev.vars        # preencha o que for usar
npm test                              # ~540 testes, 1 segundo
npm run build                         # obrigatório: o npm start roda o build
npm start                             # http://127.0.0.1:5173
node scripts/agendador.mjs            # crons na máquina (o wrangler local não dispara)
```

- Banco local: SQLite em `.wrangler/state`, por padrão **fictício**.
- Cópia de produção (precisa de `wrangler login` com acesso à conta):
  `node scripts/copiar-producao-local.mjs --sim` traz o D1 e **higieniza**
  senhas, sessões, convites e push. `--ficticio` volta ao banco de exemplo.
- Login de um clique: `DEV_LOGIN=1` em `work/dev-vars.local` (só funciona sem
  `APP_PUBLIC_HOST` e com host local).
- Navegador de teste: `npm start -- --local-protocol https` (o cookie é
  `Secure` e o WebKit o descarta em http).
- **Nunca rode dois builds ao mesmo tempo** (estoura memória).

## Testar

- `npm test`: unidade (`tests/*.test.ts`, lista em `scripts/test-crm.mjs`).
- Teste no ar: scripts `scripts/teste-*.mjs` usam **contas de auditoria** que
  nascem e morrem num `try/finally` (`scripts/com-auditoria.mjs`). Nunca rode
  dois ao mesmo tempo: eles apagam as contas um do outro.
- Ex.: `FORM_TOKEN_FILE=<arquivo> node scripts/teste-no-ar-aplicacao.mjs`.
- `curl 200` não prova que a tela funciona: confira no navegador e no console.

## Publicar com segurança

1. Sempre a partir do `master`, com `npm test` verde.
2. `npm run build && node scripts/preparar-deploy.mjs`
3. `npx wrangler deploy --config dist/server/wrangler.deploy.json`
4. Proxy (só se mudar): `npx wrangler deploy --config deploy-axo-crm/wrangler.json`
5. Confira no ar (página, login, console). Rollback: `npx wrangler rollback --name nexo-crm`.

A config de deploy é **gerada** do build; config à mão sobe um worker que
responde "Not found". `preparar-deploy.mjs` também manda nos crons: não zere a
lista. Antes de qualquer push: `node scripts/varrer-segredos.mjs` e `gitleaks git .`.

## Segredos (só nomes; valores ficam com o dono)

Lista completa e comentada em `.dev.vars.example`. Em produção (`nexo-crm`):
`APP_PUBLIC_HOST`, `EQUIPE_SEMENTE_JSON`, `SESSAO_SECRET` (legado),
`CAKTO_CLIENT_ID`, `CAKTO_CLIENT_SECRET`, `CAKTO_WEBHOOK_SECRET`, `TMB_TOKEN`,
`TMB_WEBHOOK_TOKEN`, `ZUPTOS_WEBHOOK_TOKEN`, `RELAY_URL`, `RELAY_TOKEN`,
`CRON_TOKEN`, `FORM_TOKEN`, `HUB_READ_TOKEN`, `MENTORIA_INTEGRACAO_SECRET`,
`META_APP_SECRET`, `META_VERIFY_TOKEN`, `INSTAGRAM_APP_SECRET`,
`INSTAGRAM_SYSTEM_TOKEN`, `INSTAGRAM_ACCOUNTS_JSON`, `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `RESEND_API_KEY`, `RESEND_FROM`,
`RESEND_REPLY_TO`, `REDIRECIONAR_ANTIGO`. No `axo-crm`: `HUB_READ_TOKEN`.

## Branches

| branch | estado |
|---|---|
| `master` | **= produção.** O que está publicado. |
| `proxima-versao` | **Pronta, testada no localhost, NÃO publicada.** Coluna No-show no quadro, Remarcar em verde, aba Iscas (métricas por isca) e Pagamentos da equipe (o login de teste local e a cópia de produção na máquina já estão no `master`). Atualizada com o `master`. Publicar = merge no `master` + roteiro acima. |

No repositório privado de origem existem ainda branches com trabalho não
integrado: identidade visual AXO (`axo-ui`), correção "lead novo some no nome
de outro contato" (`axo/crm-lead-some`) e atualização de segurança do Next
16.4.6 / React 19.2.9 (`axo/next-seguranca`).

## Pendências conhecidas

- **TMB**: o postback (webhook) não está cadastrado no painel deles, então a
  TMB entra só por sondagem, e a API responde **429** com frequência. A busca
  de 15 min e a reconciliação diária cobrem, com atraso.
- **Instagram e WhatsApp**: código pronto, falta o app da Meta aprovado e o
  token (`docs/canais-meta.md`).
- **Anexos**: R2 não habilitado na conta; anexo de arquivo não funciona no ar.
- **Valor do WIN**: o valor provisório que o closer informa conta nas
  métricas, mas Desempenho e comissão ainda leem só a tabela `sales`.
- **Dois ids**: duas pessoas da equipe ainda têm cadastro e conta com ids
  diferentes (`scripts/unificar-ids.mjs --todos`).
- **Kirvano**: parser pronto, `KIRVANO_WEBHOOK_TOKEN` não configurado em produção.
- **Push** só chega a quem ativou o aviso no aparelho (Administração > Avisos
  no celular mostra quem falta).
- O formulário antigo do Projeto 0 aos 100k (Netlify) continua no ar e grava
  em outro banco; o certo é apontar o tráfego para `/aplicacao`.
