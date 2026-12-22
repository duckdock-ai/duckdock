import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FILE_ROOT_PREFIX, RUN_ROOT_ENV } from './run.js';

const OWNER_ONLY = 0o700;
const SIGN_IN = /^(?:ANTHROPIC|OPENAI|GEMINI|AWS|AZURE|GOOGLE)_|(?:^|_)(?:API_KEY|AUTHORIZATION|TOKEN|SECRET|PASSWORD|CREDENTIALS?)$/i;
const OWN_PLACES = ['CLAUDE_CONFIG_DIR', 'CODEX_HOME'];
const NAME = 'Test';
const EMAIL = 'test@example.invalid';
const FIRST_BRANCH = 'main';

export const GIT_IDENTITY = { GIT_AUTHOR_NAME: NAME, GIT_AUTHOR_EMAIL: EMAIL, GIT_COMMITTER_NAME: NAME, GIT_COMMITTER_EMAIL: EMAIL };

const os = process.getBuiltinModule('node:os');
export const root = realpathSync(mkdtempSync(join(process.env[RUN_ROOT_ENV] ?? os.tmpdir(), FILE_ROOT_PREFIX)));
export const home = join(root, 'home');
const temp = join(root, 'tmp');
const user = join(root, 'user');
mkdirSync(home, { mode: OWNER_ONLY });
mkdirSync(temp);
mkdirSync(user, { mode: OWNER_ONLY });
writeFileSync(join(user, '.gitconfig'), `[user]\n\tname = ${NAME}\n\temail = ${EMAIL}\n[init]\n\tdefaultBranch = ${FIRST_BRANCH}\n`);
for (const name of [...OWN_PLACES, ...Object.keys(process.env).filter((one) => SIGN_IN.test(one))]) delete process.env[name];
Object.assign(process.env, {
  DUCKDOCK_HOME: home,
  TMPDIR: temp,
  HOME: user,
  XDG_CONFIG_HOME: join(user, '.config'),
  XDG_DATA_HOME: join(user, '.local', 'share'),
  XDG_CACHE_HOME: join(user, '.cache'),
  XDG_STATE_HOME: join(user, '.local', 'state'),
});
os.homedir = () => user;
