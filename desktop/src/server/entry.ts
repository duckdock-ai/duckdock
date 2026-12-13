import { z } from 'zod';

const Settings = z.object({
  DUCKDOCK_PORT: z.coerce.number().int().positive(),
  DUCKDOCK_WEB_DIST: z.string().min(1),
  DUCKDOCK_HOME: z.string().min(1),
});

Settings.parse(process.env);
process.stdin.on('close', () => process.exit(0));
process.stdin.resume();
await import('../../../server/src/index.js');
