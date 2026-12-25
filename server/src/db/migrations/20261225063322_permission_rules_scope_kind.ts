import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261225063322_permission_rules_scope_kind',
  statements: [
    "DROP INDEX `permission_rules_scope`;",
    "CREATE INDEX `permission_rules_scope_kind` ON `permission_rules` (`scope`,`scope_id`,`kind`);",
  ],
};
