import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213104209_task_ext',
  statements: [
    "CREATE TABLE `task_ext` (\n\t`task_id` text NOT NULL,\n\t`plugin_id` text NOT NULL,\n\t`key` text NOT NULL,\n\t`value` text NOT NULL,\n\t`v` integer NOT NULL,\n\t`updated` integer NOT NULL,\n\tCONSTRAINT `task_ext_pk` PRIMARY KEY(`task_id`, `plugin_id`, `key`),\n\tCONSTRAINT `fk_task_ext_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE\n);",
    "CREATE INDEX `task_ext_plugin` ON `task_ext` (`plugin_id`,`key`);",
  ],
};
