import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { root } from './env.js';

const manifest = z.object({ version: z.string() });
const commit = () => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
export const release = () => manifest.parse(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))).version;
export const version = () => { const at = commit(); return `${release()}${at ? ` (${at})` : ''}`; };
