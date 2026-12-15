import { z } from 'zod';
import { BWRAP_MODE, runBwrap } from '../../../server/src/agents/adapters/duckdock/bwrapRun.js';
import { runnerInBinary } from '../../../server/src/agents/adapters/duckdock/linuxSandbox.js';
import { stopServer } from '../../../server/src/platform/serverStop.js';

const Settings = z.object({
  DUCKDOCK_PORT: z.coerce.number().int().nonnegative(),
  DUCKDOCK_WEB_DIST: z.string().min(1),
  DUCKDOCK_HOME: z.string().min(1),
});

const [mode, ...rest] = process.argv.slice(2);
if (mode === BWRAP_MODE) runBwrap(rest, [BWRAP_MODE]);
else {
  Settings.parse(process.env);
  runnerInBinary();
  process.stdin.on('close', () => void stopServer());
  process.stdin.resume();
  await import('../../../server/src/index.js');
}
