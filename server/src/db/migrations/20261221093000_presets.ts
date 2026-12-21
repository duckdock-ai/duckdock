import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261221093000_presets',
  statements: [
    "UPDATE projects SET permission_template = CASE permission_template WHEN 'strict' THEN 'ask' WHEN 'normal' THEN 'auto' WHEN 'trusted' THEN 'full' ELSE permission_template END",
    "UPDATE permission_rules SET revoked_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000, revoked_by = 'template' WHERE origin = 'template' AND template IN ('strict', 'normal', 'trusted') AND revoked_at IS NULL",
  ],
};
