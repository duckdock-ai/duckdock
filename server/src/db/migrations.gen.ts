import type { Migration } from './migrate.js';
import { migration as m0 } from './migrations/20261213102607_schema.js';
import { migration as m1 } from './migrations/20261213102608_search.js';
import { migration as m2 } from './migrations/20261213104209_task_ext.js';
import { migration as m3 } from './migrations/20261213110029_agent_sessions.js';
import { migration as m4 } from './migrations/20261213112510_version_name.js';
import { migration as m5 } from './migrations/20261213113036_run_context.js';
import { migration as m6 } from './migrations/20261213123713_plugin_state.js';
import { migration as m7 } from './migrations/20261213130404_improvements.js';
import { migration as m8 } from './migrations/20261213134441_trials.js';
import { migration as m9 } from './migrations/20261213141736_notify_settings.js';
import { migration as m10 } from './migrations/20261213141738_notices_without_browser.js';
import { migration as m11 } from './migrations/20261213150924_connection_owner.js';

export const MIGRATIONS: Migration[] = [m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11];
