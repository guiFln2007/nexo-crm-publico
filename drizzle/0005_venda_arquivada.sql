-- Exclusão suave de venda.
--
-- O CRM é o da mentoria: venda de low ticket só entra como downsell (comprador
-- que já é lead) ou registrada na mão. O que entrou antes da regra não é
-- apagado — ganha `archived_at` e some do dashboard, do faturamento e do aviso.
ALTER TABLE sales ADD COLUMN archived_at TEXT;
CREATE INDEX IF NOT EXISTS idx_sales_archived ON sales (archived_at);
