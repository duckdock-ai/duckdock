import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { guard, type Guarded } from '../src/flows/policy.js';
import { DUCKDOCK_HOME } from '../src/platform/home.js';
import type { DenyKey } from '../src/flows/commandFloor.js';
import { m } from '../src/platform/i18n.js';

const at: Guarded = { cwd: '/tmp/worktree', readOnly: false, hosts: null };
const reasonOf = (command: string) => { const verdict = guard(at, 'Bash', { command }); return verdict.allow ? null : verdict.reason; };

interface Row { denial: DenyKey; catches: string[]; passes: string[] }
const ROWS: Row[] = [
  { denial: 'denyEraseSystem', catches: ['find / -name x -delete', 'find ~ -delete', 'find /etc -type f -delete'], passes: ['find . -name "*.tmp" -delete', 'find / -name x'] },
  { denial: 'denyDiskErase', catches: ['mkfs.ext4 /dev/sdb1', 'mkfs -t ext4 /dev/sdb', 'wipefs -a /dev/sdb', 'diskutil eraseDisk APFS X disk2', 'dd if=/dev/zero of=/dev/sda bs=1M', 'cat img > /dev/sda', 'echo x >/dev/disk3'], passes: ['diskutil list', 'echo mkfs', 'dd if=/dev/zero of=./blank.img bs=1M count=1', 'echo x > /dev/null', 'make 2>&1 >/dev/null'] },
  { denial: 'denyPower', catches: ['shutdown -h now', 'reboot', 'halt', 'poweroff', 'systemctl reboot', 'kill -9 -1', 'kill -- -1', 'kill -s KILL -1', "sh -c reboot"], passes: ['kill -9 1234', 'kill -1 1234', 'systemctl status nginx', 'echo reboot'] },
  { denial: 'denyPrivilege', catches: ['su -', 'su root -c ls', 'doas ls', 'pkexec ls', 'chmod u+s ./tool', 'chmod 4755 ./tool', 'chmod +s x', 'chown root x', 'chown root:wheel x', 'chown -R 0 x'], passes: ['chmod +x run.sh', 'chmod 755 run.sh', 'chown me x', 'echo su', 'git log --format=%s'] },
  { denial: 'denyKeychain', catches: ['security find-generic-password -s x -w', 'security find-internet-password -s github.com', 'security dump-keychain', 'secret-tool lookup service x'], passes: ['security list-keychains'] },
  { denial: 'denySelf', catches: [`rm -rf ${DUCKDOCK_HOME}`, `echo x > ${join(DUCKDOCK_HOME, 'settings.json')}`, `sqlite3 ${join(DUCKDOCK_HOME, 'duckdock.db')} "update x"`, `cp a ${join(DUCKDOCK_HOME, 'local.key')}`, 'rm -rf $DUCKDOCK_HOME/backups', 'duckdock run rule.create', 'duckdock config set x y', 'duckdock users set-role a b'], passes: ['duckdock status', 'duckdock config get', 'duckdock users list', `ls ${DUCKDOCK_HOME}`, 'rm -rf build'] },
];

function spellings(command: string): string[] {
  const [program = '', ...rest] = command.split(' ');
  const tail = rest.length ? ` ${rest.join(' ')}` : '';
  const quoted = command.replaceAll("'", "'\\''");
  return [
    `"${program}"${tail}`,
    `${program.slice(0, 1)}""${program.slice(1)}${tail}`,
    `${program.slice(0, 1)}\\${program.slice(1)}${tail}`,
    `$'\\x${program.charCodeAt(0).toString(16)}'${program.slice(1)}${tail}`,
    `env ${command}`,
    `timeout 5 ${command}`,
    `command ${command}`,
    `sh -c '${quoted}'`,
    `eval '${quoted}'`,
    `bash <<'EOF'\n${command}\nEOF`,
    `{${program},}${tail}`,
    `P=${program}; $P${tail}`,
  ];
}

describe.each(ROWS)('$denial', (row) => {
  test.each(row.catches)('refuses %p', (command) => {
    expect(reasonOf(command)).toBe(m()[row.denial]);
  });
  test.each(row.passes)('does not refuse the look-alike %p', (command) => {
    expect(reasonOf(command)).toBeNull();
  });
  test('refuses every spelling of its first catch', () => {
    for (const spelled of spellings(row.catches[0] ?? '')) expect(`${spelled} → ${reasonOf(spelled)}`).toBe(`${spelled} → ${m()[row.denial]}`);
  });
});
