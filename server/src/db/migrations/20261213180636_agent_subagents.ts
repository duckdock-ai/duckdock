import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213180636_agent_subagents',
  statements: [
    "ALTER TABLE `agents` ADD `subagents` integer DEFAULT 0 NOT NULL;",
  ],
};
