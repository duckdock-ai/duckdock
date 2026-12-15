import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261215052241_ask_cause',
  statements: [
    "ALTER TABLE `asks` ADD `cause_rule_id` text;",
  ],
};
