import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { holdChild, stopServer } from '../../src/platform/serverStop.js';

const LONGER_THAN_THE_TEST_SECONDS = '300';
const [, , pidPath] = process.argv;
if (!pidPath) throw new Error('stopWithLateChild needs the file to write the late pid to');
const start = () => { const child = spawn('sleep', [LONGER_THAN_THE_TEST_SECONDS], { detached: true, stdio: 'ignore' }); holdChild(child); return child; };
start().once('exit', () => { writeFileSync(pidPath, String(start().pid)); });
await stopServer();
