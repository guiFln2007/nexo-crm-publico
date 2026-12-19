ALTER TABLE `sales` ADD `original_currency` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `original_gross_cents` integer;--> statement-breakpoint
ALTER TABLE `sales` ADD `original_net_cents` integer;--> statement-breakpoint
ALTER TABLE `sales` ADD `fx_rate` real;--> statement-breakpoint
ALTER TABLE `sales` ADD `fx_date` text;
