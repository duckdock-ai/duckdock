import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214195619_system_problems',
  statements: [
    "ALTER TABLE `runs` ADD `failure` text;",
    "ALTER TABLE `runs` ADD `error` text;",
    "ALTER TABLE `runs` ADD `fingerprint` text;",
    "ALTER TABLE `tasks` ADD `problem_id` text;",
    "ALTER TABLE `problems` ADD `fingerprint` text;",
    "ALTER TABLE `problems` ADD `connection_id` text;",
    "CREATE INDEX `runs_fingerprint` ON `runs` (`fingerprint`,`ended`);",
    "CREATE UNIQUE INDEX `problems_open_fingerprint` ON `problems` (`fingerprint`) WHERE \"problems\".\"resolved\" IS NULL;",
  ],
};
