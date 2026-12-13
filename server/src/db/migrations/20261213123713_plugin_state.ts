import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213123713_plugin_state',
  statements: [
    "CREATE TABLE `plugin_state` (\n\t`plugin_id` text NOT NULL,\n\t`namespace` text NOT NULL,\n\t`key` text NOT NULL,\n\t`value` text NOT NULL,\n\t`created` integer NOT NULL,\n\t`expires` integer,\n\tCONSTRAINT `plugin_state_pk` PRIMARY KEY(`plugin_id`, `namespace`, `key`)\n);",
    "CREATE INDEX `plugin_state_expires` ON `plugin_state` (`expires`);",
  ],
};
