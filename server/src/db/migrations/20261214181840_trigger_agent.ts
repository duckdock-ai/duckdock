import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214181840_trigger_agent',
  statements: [
    "ALTER TABLE `triggers` ADD `agent_id` text;",
  ],
};
