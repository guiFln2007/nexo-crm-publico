CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`user_email` text,
	`action` text NOT NULL,
	`entity` text,
	`entity_id` text,
	`detail` text,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_at_idx` ON `audit_log` (`at`);--> statement-breakpoint
CREATE INDEX `audit_action_idx` ON `audit_log` (`action`,`at`);--> statement-breakpoint
CREATE TABLE `buyer_identities` (
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`buyer_id` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`kind`, `value`),
	FOREIGN KEY (`buyer_id`) REFERENCES `buyers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `buyer_identities_buyer_idx` ON `buyer_identities` (`buyer_id`);--> statement-breakpoint
CREATE TABLE `buyers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`email` text,
	`phone` text,
	`document` text,
	`first_purchase_at` text,
	`last_purchase_at` text,
	`lifetime_cents` integer DEFAULT 0 NOT NULL,
	`purchase_count` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'ativo' NOT NULL,
	`first_utm_source` text,
	`first_utm_campaign` text,
	`moved_to_pipeline_at` text,
	`contact_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `buyers_email_idx` ON `buyers` (`email`);--> statement-breakpoint
CREATE INDEX `buyers_phone_idx` ON `buyers` (`phone`);--> statement-breakpoint
CREATE INDEX `buyers_last_idx` ON `buyers` (`last_purchase_at`);--> statement-breakpoint
CREATE TABLE `installments` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`number` integer NOT NULL,
	`external_id` text,
	`amount_cents` integer DEFAULT 0 NOT NULL,
	`due_at` text,
	`paid_at` text,
	`status` text DEFAULT 'aberta' NOT NULL,
	`estimated` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `installments_sale_number_idx` ON `installments` (`sale_id`,`number`);--> statement-breakpoint
CREATE INDEX `installments_due_idx` ON `installments` (`due_at`,`status`);--> statement-breakpoint
CREATE TABLE `invites` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	`created_by` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invites_token_hash_unique` ON `invites` (`token_hash`);--> statement-breakpoint
CREATE INDEX `invites_user_idx` ON `invites` (`user_id`,`kind`);--> statement-breakpoint
CREATE TABLE `login_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`success` integer NOT NULL,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `login_attempts_email_idx` ON `login_attempts` (`email`,`at`);--> statement-breakpoint
CREATE TABLE `products` (
	`platform` text NOT NULL,
	`external_id` text NOT NULL,
	`name` text NOT NULL,
	`price_cents` integer DEFAULT 0 NOT NULL,
	`kind` text,
	`status` text,
	`line` text DEFAULT 'A_CLASSIFICAR' NOT NULL,
	`in_buyer_base` integer DEFAULT false NOT NULL,
	`classified_at` text,
	`classified_by` text,
	`first_seen_at` text NOT NULL,
	`synced_at` text NOT NULL,
	PRIMARY KEY(`platform`, `external_id`)
);
--> statement-breakpoint
CREATE INDEX `products_line_idx` ON `products` (`line`);--> statement-breakpoint
CREATE TABLE `sales` (
	`id` text PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`order_id` text NOT NULL,
	`product_external_id` text,
	`product_name` text DEFAULT '' NOT NULL,
	`line` text DEFAULT 'A_CLASSIFICAR' NOT NULL,
	`buyer_id` text,
	`gross_cents` integer DEFAULT 0 NOT NULL,
	`discount_cents` integer DEFAULT 0 NOT NULL,
	`fee_cents` integer DEFAULT 0 NOT NULL,
	`net_cents` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'BRL' NOT NULL,
	`payment_method` text,
	`installments` integer DEFAULT 1 NOT NULL,
	`status` text NOT NULL,
	`raw_status` text,
	`created_at` text,
	`paid_at` text,
	`refunded_at` text,
	`chargeback_at` text,
	`canceled_at` text,
	`utm_source` text,
	`utm_medium` text,
	`utm_campaign` text,
	`utm_term` text,
	`utm_content` text,
	`financing_status` text,
	`deal_id` text,
	`source` text NOT NULL,
	`synced_at` text NOT NULL,
	FOREIGN KEY (`buyer_id`) REFERENCES `buyers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_order_idx` ON `sales` (`platform`,`order_id`);--> statement-breakpoint
CREATE INDEX `sales_line_idx` ON `sales` (`line`,`status`);--> statement-breakpoint
CREATE INDEX `sales_paid_idx` ON `sales` (`paid_at`);--> statement-breakpoint
CREATE INDEX `sales_buyer_idx` ON `sales` (`buyer_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`revoked_at` text,
	`user_agent` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `sync_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`kind` text NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`created` integer DEFAULT 0 NOT NULL,
	`updated` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL,
	`error` text,
	`triggered_by` text
);
--> statement-breakpoint
CREATE INDEX `sync_runs_platform_idx` ON `sync_runs` (`platform`,`started_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`password_hash` text,
	`password_salt` text,
	`password_iterations` integer,
	`active` integer DEFAULT true NOT NULL,
	`last_login_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`platform` text NOT NULL,
	`external_event_id` text NOT NULL,
	`event` text,
	`signature_ok` integer NOT NULL,
	`body_hash` text NOT NULL,
	`received_at` text NOT NULL,
	`processed_at` text,
	`error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `webhook_events_idx` ON `webhook_events` (`platform`,`external_event_id`);--> statement-breakpoint
CREATE INDEX `webhook_events_at_idx` ON `webhook_events` (`received_at`);