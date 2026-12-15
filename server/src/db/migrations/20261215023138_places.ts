import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215023138_places',
  statements: [
    "CREATE TABLE `places` (\n\t`id` text PRIMARY KEY,\n\t`name` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`settings` text DEFAULT '{}' NOT NULL,\n\t`secret` text,\n\t`lifetime` text DEFAULT 'task' NOT NULL,\n\t`idle_minutes` integer DEFAULT 30 NOT NULL,\n\t`state` text DEFAULT 'unknown' NOT NULL,\n\t`checked` integer,\n\t`detail` text,\n\t`created` integer NOT NULL,\n\t`updated` integer NOT NULL\n);",
    "ALTER TABLE `agents` ADD `place_id` text REFERENCES places(id) ON DELETE SET NULL;",
    "ALTER TABLE `projects` ADD `place_id` text REFERENCES places(id) ON DELETE SET NULL;",
    "ALTER TABLE `tasks` ADD `place_id` text REFERENCES places(id) ON DELETE SET NULL;",
    "ALTER TABLE `tasks` ADD `placed_on` text;",
    "CREATE UNIQUE INDEX `places_name` ON `places` (`name`);",
  ],
};
