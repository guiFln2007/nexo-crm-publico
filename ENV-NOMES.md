# Variáveis de ambiente — nexo-crm2

Só os NOMES. Em produção cada um é segredo do Worker
(`wrangler secret put NOME`); em desenvolvimento, `.dev.vars`, que não entra no
repositório. O gabarito em branco é o `.dev.vars.example`.

## Sessão (obrigatório)
- `SESSAO_SECRET`

## Cakto
- `CAKTO_CLIENT_ID`
- `CAKTO_CLIENT_SECRET`
- `CAKTO_WEBHOOK_SECRET`

## TMB
- `TMB_TOKEN`
- `TMB_WEBHOOK_TOKEN`

## Zuptos
- `ZUPTOS_WEBHOOK_TOKEN`

## Relay de webhooks
- `RELAY_URL`
- `RELAY_TOKEN`

## Crons e serviço
- `CRON_TOKEN`
- `CRM_EVENT_SECRET`
- `CRM_SERVICE_TOKEN`
- `CRM_ORIGIN`
- `CRM_AUTOMATION_SERVICE_ENABLED`
- `CRM_AUTOMATION_SCHEDULE_ACTIVE`

## Meta: Instagram e WhatsApp
- `META_APP_SECRET`
- `META_VERIFY_TOKEN`
- `INSTAGRAM_APP_SECRET`
- `INSTAGRAM_SYSTEM_TOKEN`
- `INSTAGRAM_VERIFY_TOKEN`
- `INSTAGRAM_ACCOUNTS_JSON`
- `WHATSAPP_ACCOUNTS_JSON`

## Mentoria
- `MENTORIA_INTEGRACAO_SECRET`
- `MENTORIA_LIBERACAO_URL`

## E-mail (Resend)
- `RESEND_API_KEY`
- `RESEND_FROM`
- `RESEND_REPLY_TO`
- `RESEND_DOMINIO`

## Notificação push (Web Push)
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT`

## IA
- `OPENAI_API_KEY`
- `OPENAI_MODEL`

## Endereços
- `APP_URL`
- `APP_PUBLIC_HOST`
- `NEXO_URL`

## Bindings e desenvolvimento
- `BUCKET` — R2
- `CONNECTORS`
- `DEV`
- `DEV_LOGIN`
- `CONFIRMAR`
- `SITES_RUNTIME_ROOT`
- `SITES_INSTALL_REPORT_PATH`
