import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215035637_webhooks',
  statements: [
    "CREATE TABLE `webhook_deliveries` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT,\n\t`webhook_id` text NOT NULL,\n\t`delivery` text NOT NULL,\n\t`received` integer NOT NULL,\n\t`outcome` text NOT NULL,\n\t`kind` text DEFAULT '' NOT NULL,\n\t`task_id` text,\n\tCONSTRAINT `fk_webhook_deliveries_webhook_id_webhooks_id_fk` FOREIGN KEY (`webhook_id`) REFERENCES `webhooks`(`id`) ON DELETE CASCADE\n);",
    "CREATE TABLE `webhooks` (\n\t`id` text PRIMARY KEY,\n\t`project_id` text NOT NULL,\n\t`name` text NOT NULL,\n\t`secret` text NOT NULL,\n\t`title` text NOT NULL,\n\t`description` text DEFAULT '' NOT NULL,\n\t`pipeline_id` text,\n\t`agent_id` text,\n\t`created` integer NOT NULL,\n\t`rotated` integer NOT NULL,\n\tCONSTRAINT `fk_webhooks_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `webhook_deliveries_hook` ON `webhook_deliveries` (`webhook_id`,`received`);",
    "CREATE INDEX `webhook_deliveries_seen` ON `webhook_deliveries` (`webhook_id`,`delivery`);",
  ],
};
