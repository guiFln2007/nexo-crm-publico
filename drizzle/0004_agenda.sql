CREATE TABLE IF NOT EXISTS `agenda_regras` (
  `id` text PRIMARY KEY NOT NULL,
  `member_id` text NOT NULL,
  `dia` integer NOT NULL,
  `inicio` text NOT NULL,
  `fim` text NOT NULL,
  `criado_em` text NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `agenda_regras_membro_idx` ON `agenda_regras` (`member_id`,`dia`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `agenda_excecoes` (
  `id` text PRIMARY KEY NOT NULL,
  `member_id` text NOT NULL,
  `data` text NOT NULL,
  `tipo` text NOT NULL,
  `inicio` text,
  `fim` text,
  `criado_em` text NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `agenda_excecoes_data_idx` ON `agenda_excecoes` (`data`,`member_id`);
