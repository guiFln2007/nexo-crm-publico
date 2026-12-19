import { sqliteTable, text, integer, index, uniqueIndex, primaryKey, real } from "drizzle-orm/sqlite-core";

// Documento versionado do CRM (pipeline, leads, agenda). Mantido como estava.
export const workspaces = sqliteTable("crm_workspaces", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), data: text("data").notNull(), revision: integer("revision").notNull().default(0), updatedAt: text("updated_at").notNull(),
});

// ----------------------------------------------------------------------------
// Acesso. Só os e-mails cadastrados aqui entram; não existe cadastro aberto.
// ----------------------------------------------------------------------------
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),          // sempre normalizado em minúsculas
  name: text("name").notNull(),
  role: text("role", { enum: ["admin", "member"] }).notNull(),
  // PBKDF2-SHA256: o runtime do Workers não tem argon2/bcrypt nativo.
  passwordHash: text("password_hash"), passwordSalt: text("password_salt"), passwordIterations: integer("password_iterations"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  lastLoginAt: text("last_login_at"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

// Convite e redefinição usam a mesma tabela: só o hash do token é guardado.
export const invites = sqliteTable("invites", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id),
  kind: text("kind", { enum: ["invite", "reset"] }).notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(), usedAt: text("used_at"),
  createdBy: text("created_by"), createdAt: text("created_at").notNull(),
}, (t) => [index("invites_user_idx").on(t.userId, t.kind)]);

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(), createdAt: text("created_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(), revokedAt: text("revoked_at"),
  userAgent: text("user_agent"),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

// Bloqueio após 5 erros. Guarda e-mail tentado, nunca a senha.
export const loginAttempts = sqliteTable("login_attempts", {
  id: text("id").primaryKey(), email: text("email").notNull(),
  success: integer("success", { mode: "boolean" }).notNull(), at: text("at").notNull(),
}, (t) => [index("login_attempts_email_idx").on(t.email, t.at)]);

// Quem fez o quê em lead, venda, exportação, importação e acesso.
export const auditLog = sqliteTable("audit_log", {
  id: text("id").primaryKey(),
  userId: text("user_id"), userEmail: text("user_email"),
  action: text("action").notNull(),                 // ex.: export.buyers, sale.import, lead.move
  entity: text("entity"), entityId: text("entity_id"),
  detail: text("detail"),                           // JSON sem dado pessoal
  at: text("at").notNull(),
}, (t) => [index("audit_at_idx").on(t.at), index("audit_action_idx").on(t.action, t.at)]);

// ----------------------------------------------------------------------------
// Catálogo das plataformas. A linha de cada produto é aprovada pelo dono.
// ----------------------------------------------------------------------------
export const LINES = ["MENTORIA", "LTA", "LTG", "RATO_ADS", "ADS_BORBA", "PERSONA_ADS_BORBA", "OUTROS", "A_CLASSIFICAR"] as const;
// "manual" é a venda registrada na mão, pela tela Leads, quando ela não foi
// rastreada por nenhuma plataforma (Pix na conta, por exemplo). Entra nos
// mesmos totais; o que a distingue é `source = 'manual'` e o rótulo.
export const PLATFORMS = ["cakto", "tmb", "zuptos", "manual"] as const;

export const products = sqliteTable("products", {
  platform: text("platform", { enum: PLATFORMS }).notNull(),
  externalId: text("external_id").notNull(),
  name: text("name").notNull(),
  priceCents: integer("price_cents").notNull().default(0),
  kind: text("kind"),                               // unique | subscription
  status: text("status"),                           // status na plataforma de origem
  line: text("line", { enum: LINES }).notNull().default("A_CLASSIFICAR"),
  // Produto fora do escopo aprovado não entra na base de compradores.
  inBuyerBase: integer("in_buyer_base", { mode: "boolean" }).notNull().default(false),
  classifiedAt: text("classified_at"), classifiedBy: text("classified_by"),
  firstSeenAt: text("first_seen_at").notNull(), syncedAt: text("synced_at").notNull(),
}, (t) => [primaryKey({ columns: [t.platform, t.externalId] }), index("products_line_idx").on(t.line)]);

// ----------------------------------------------------------------------------
// Compradores: uma pessoa = um registro, unificada por e-mail e telefone.
// ----------------------------------------------------------------------------
export const buyers = sqliteTable("buyers", {
  id: text("id").primaryKey(),
  name: text("name").notNull().default(""),
  email: text("email"),                             // normalizado
  phone: text("phone"),                             // E.164 (+55...)
  document: text("document"),                       // só dígitos
  firstPurchaseAt: text("first_purchase_at"), lastPurchaseAt: text("last_purchase_at"),
  lifetimeCents: integer("lifetime_cents").notNull().default(0),
  purchaseCount: integer("purchase_count").notNull().default(0),
  status: text("status", { enum: ["ativo", "reembolsou", "chargeback"] }).notNull().default("ativo"),
  firstUtmSource: text("first_utm_source"), firstUtmCampaign: text("first_utm_campaign"),
  movedToPipelineAt: text("moved_to_pipeline_at"), contactId: text("contact_id"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("buyers_email_idx").on(t.email), index("buyers_phone_idx").on(t.phone), index("buyers_last_idx").on(t.lastPurchaseAt)]);

// Chaves que apontam para o mesmo comprador. Resolve fusão de registros.
export const buyerIdentities = sqliteTable("buyer_identities", {
  kind: text("kind", { enum: ["email", "phone", "document"] }).notNull(),
  value: text("value").notNull(),
  buyerId: text("buyer_id").notNull().references(() => buyers.id),
  createdAt: text("created_at").notNull(),
}, (t) => [primaryKey({ columns: [t.kind, t.value] }), index("buyer_identities_buyer_idx").on(t.buyerId)]);

// ----------------------------------------------------------------------------
// Vendas. Idempotência por (plataforma, pedido). Dinheiro sempre em centavos.
// ----------------------------------------------------------------------------
export const sales = sqliteTable("sales", {
  id: text("id").primaryKey(),
  platform: text("platform", { enum: PLATFORMS }).notNull(),
  orderId: text("order_id").notNull(),
  productExternalId: text("product_external_id"), productName: text("product_name").notNull().default(""),
  line: text("line", { enum: LINES }).notNull().default("A_CLASSIFICAR"),
  buyerId: text("buyer_id").references(() => buyers.id),
  grossCents: integer("gross_cents").notNull().default(0),
  discountCents: integer("discount_cents").notNull().default(0),
  feeCents: integer("fee_cents").notNull().default(0),
  // Comissão de coprodutor e afiliado: dinheiro que entrou mas não é dele.
  // A mentoria da Cakto é 50/25/25, então sem esta coluna o líquido mentia.
  partnerCents: integer("partner_cents").notNull().default(0),
  // O que sobra para ele: bruto - taxa - parceiros.
  netCents: integer("net_cents").notNull().default(0),
  // Moeda das colunas de dinheiro desta linha — sempre BRL quando houve
  // conversão. Quem lê um total não precisa saber de câmbio.
  currency: text("currency").notNull().default("BRL"),
  // Venda que nasceu em outra moeda guarda o original ao lado, com a cotação
  // usada, para a tela mostrar "US$ 1.079,24 (≈ R$ 6.058,55)" e para a conta
  // ser auditável. NULL quando a venda nasceu em real.
  originalCurrency: text("original_currency"),
  originalGrossCents: integer("original_gross_cents"),
  originalNetCents: integer("original_net_cents"),
  fxRate: real("fx_rate"),                          // reais por unidade da moeda
  fxDate: text("fx_date"),                          // dia da PTAX aplicada
  paymentMethod: text("payment_method"), installments: integer("installments").notNull().default(1),
  // Status normalizado entre as três plataformas.
  status: text("status", { enum: ["aprovada", "pendente", "reembolsada", "chargeback", "cancelada", "recusada"] }).notNull(),
  rawStatus: text("raw_status"),                    // status cru da origem, para auditoria
  createdAt: text("created_at"), paidAt: text("paid_at"),
  refundedAt: text("refunded_at"), chargebackAt: text("chargeback_at"), canceledAt: text("canceled_at"),
  utmSource: text("utm_source"), utmMedium: text("utm_medium"), utmCampaign: text("utm_campaign"),
  utmTerm: text("utm_term"), utmContent: text("utm_content"),
  // Só TMB/boleto parcelado: saúde do financiamento no nível do pedido.
  financingStatus: text("financing_status"),
  dealId: text("deal_id"),                          // oportunidade no documento do CRM, quando houver
  source: text("source", { enum: ["api", "webhook", "csv", "manual"] }).notNull(),
  syncedAt: text("synced_at").notNull(),
}, (t) => [
  uniqueIndex("sales_order_idx").on(t.platform, t.orderId),
  index("sales_line_idx").on(t.line, t.status),
  index("sales_paid_idx").on(t.paidAt),
  index("sales_buyer_idx").on(t.buyerId),
]);

// Parcela do boleto parcelado. Idempotente por (venda, número).
export const installments = sqliteTable("installments", {
  id: text("id").primaryKey(),
  saleId: text("sale_id").notNull().references(() => sales.id),
  number: integer("number").notNull(),
  externalId: text("external_id"),
  amountCents: integer("amount_cents").notNull().default(0),
  dueAt: text("due_at"), paidAt: text("paid_at"),
  status: text("status", { enum: ["aberta", "paga", "atrasada", "estornada", "cancelada"] }).notNull().default("aberta"),
  // true quando a parcela foi derivada do pedido, não confirmada pelo webhook.
  estimated: integer("estimated", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull(),
}, (t) => [uniqueIndex("installments_sale_number_idx").on(t.saleId, t.number), index("installments_due_idx").on(t.dueAt, t.status)]);

// ----------------------------------------------------------------------------
// Operação da integração.
// ----------------------------------------------------------------------------
// Webhook recebido. Dedupe por (plataforma, id do evento) e recusa sem assinatura.
export const webhookEvents = sqliteTable("webhook_events", {
  id: text("id").primaryKey(),
  platform: text("platform", { enum: PLATFORMS }).notNull(),
  externalEventId: text("external_event_id").notNull(),
  event: text("event"),
  signatureOk: integer("signature_ok", { mode: "boolean" }).notNull(),
  bodyHash: text("body_hash").notNull(),
  receivedAt: text("received_at").notNull(), processedAt: text("processed_at"),
  error: text("error"),
}, (t) => [uniqueIndex("webhook_events_idx").on(t.platform, t.externalEventId), index("webhook_events_at_idx").on(t.receivedAt)]);

// Histórico de importação e reconciliação, por plataforma.
export const syncRuns = sqliteTable("sync_runs", {
  id: text("id").primaryKey(),
  platform: text("platform", { enum: PLATFORMS }).notNull(),
  kind: text("kind", { enum: ["full", "reconcile", "products", "csv"] }).notNull(),
  startedAt: text("started_at").notNull(), finishedAt: text("finished_at"),
  created: integer("created").notNull().default(0), updated: integer("updated").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  error: text("error"), triggeredBy: text("triggered_by"),
}, (t) => [index("sync_runs_platform_idx").on(t.platform, t.startedAt)]);
