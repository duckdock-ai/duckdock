import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214205444_deliveries',
  statements: [
    "CREATE TABLE `deliveries` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT,\n\t`notice_id` integer,\n\t`person` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`connection` text NOT NULL,\n\t`channel` text NOT NULL,\n\t`text` text NOT NULL,\n\t`status` text NOT NULL,\n\t`attempts` integer DEFAULT 0 NOT NULL,\n\t`next_at` integer,\n\t`external_id` text,\n\t`thread_id` text,\n\t`seen` text,\n\t`last_error` text,\n\t`maybe_repeat` integer DEFAULT 0 NOT NULL,\n\t`created` integer NOT NULL,\n\t`updated` integer NOT NULL,\n\tCONSTRAINT `fk_deliveries_notice_id_notices_id_fk` FOREIGN KEY (`notice_id`) REFERENCES `notices`(`id`) ON DELETE SET NULL\n);",
    "CREATE INDEX `deliveries_due` ON `deliveries` (`status`,`next_at`);",
    "CREATE INDEX `deliveries_notice` ON `deliveries` (`notice_id`);",
    "CREATE UNIQUE INDEX `deliveries_once` ON `deliveries` (`notice_id`,`person`,`connection`,`channel`);",
    "ALTER TABLE `notify_settings` DROP COLUMN `chat_problem`;",
  ],
};
