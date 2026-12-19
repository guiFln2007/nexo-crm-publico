declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
    CRM_AUTOMATION_SERVICE_ENABLED?: string;
    CRM_AUTOMATION_SCHEDULE_ACTIVE?: string;
    CRM_EVENT_SECRET?: string;
    INSTAGRAM_APP_SECRET?: string;
    INSTAGRAM_ACCOUNTS_JSON?: string;
    INSTAGRAM_SYSTEM_TOKEN?: string;
    BUCKET?: R2Bucket;

    // --- Integrações de venda (lib/integracoes) ---
    CAKTO_CLIENT_ID?: string;
    CAKTO_CLIENT_SECRET?: string;
    CAKTO_WEBHOOK_SECRET?: string;
    TMB_TOKEN?: string;
    TMB_WEBHOOK_TOKEN?: string;
    ZUPTOS_WEBHOOK_TOKEN?: string;

    // --- Canais de conversa pela Cloud API da Meta (lib/integracoes/meta) ---
    // WhatsApp: a assinatura é do app Meta, então o segredo é o mesmo do
    // Instagram quando os dois ficam no mesmo aplicativo.
    META_APP_SECRET?: string;
    META_VERIFY_TOKEN?: string;
    WHATSAPP_ACCOUNTS_JSON?: string;

    // --- Relay de webhooks na Vercel (projeto nexo-webhooks) ---
    RELAY_URL?: string;
    RELAY_TOKEN?: string;

    // --- Sessão própria, convites e host público ---
    SESSAO_SECRET?: string;
    APP_URL?: string;
    APP_PUBLIC_HOST?: string;
    RESEND_API_KEY?: string;
    RESEND_FROM?: string;
  }
}
