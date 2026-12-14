import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214220750_epics',
  statements: [
    "UPDATE `tasks` SET `kind` = 'epic' WHERE `kind` = 'story';",
    "UPDATE `views` SET `settings` = replace(`settings`, '\"$story\"', '\"$epic\"');",
  ],
};
