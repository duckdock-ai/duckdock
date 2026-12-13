import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { asClaude, contentsOf, findManifest, settingsSchemaOf } from '../src/plugins/standard/formats.js';
import { fieldsOf } from '../src/platform/fields.shared.js';
import { describedOf } from '../src/plugins/described.js';

const made: string[] = [];
afterAll(() => { for (const one of made) rmSync(one, { recursive: true, force: true }); });
function folder(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'duckdock-plugin-'));
  made.push(root);
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  return root;
}

test('a Claude Code plugin is read with its skills, commands, agents, hooks and a bare MCP file', () => {
  const root = folder({
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'reviewer', version: '1.2.0', description: 'Reviews code' }),
    'skills/tidy/SKILL.md': '---\nname: tidy\ndescription: Tidy imports\n---\nBody',
    'commands/frontend/component.md': '---\ndescription: Make a component\n---\n',
    'agents/critic.md': '---\nname: critic\ndescription: Finds faults\n---\nYou find faults.',
    'hooks/hooks.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '${CLAUDE_PLUGIN_ROOT}/check.sh' }] }] } }),
    '.mcp.json': JSON.stringify({ github: { type: 'http', url: 'https://api.example.com/mcp', http_headers: { Authorization: 'x' } } }),
  });
  const found = findManifest(root);
  expect(found.dialect).toBe('claude');
  const contents = contentsOf(root, found, 'folder');
  expect(contents.name).toBe('reviewer');
  expect(contents.skills).toEqual([{ name: 'tidy', description: 'Tidy imports' }]);
  expect(contents.commands).toEqual([{ name: 'frontend:component', description: 'Make a component' }]);
  expect(contents.agents).toEqual([{ name: 'critic', description: 'Finds faults' }]);
  expect(contents.hooks).toEqual([{ event: 'PreToolUse', command: '${CLAUDE_PLUGIN_ROOT}/check.sh' }]);
  expect(contents.mcp).toEqual([{ name: 'github', kind: 'http', target: 'https://api.example.com/mcp' }]);
});

test('a Cursor plugin is brought to the Claude layout, and what does not load is said', () => {
  const root = folder({
    '.cursor-plugin/plugin.json': JSON.stringify({ name: 'pstack', description: 'Playbooks', skills: 'playbooks' }),
    'playbooks/ship/SKILL.md': '---\nname: ship\ndescription: Ship a change\n---\n',
    'mcp.json': JSON.stringify({ mcpServers: { docs: { command: 'npx', args: ['docs-mcp'] } } }),
    'hooks/hooks.json': JSON.stringify({ version: 1, hooks: { beforeShellExecution: [{ command: './guard.sh' }] } }),
    'rules/style.mdc': '---\nalwaysApply: true\n---\nWrite short.',
  });
  const found = findManifest(root);
  expect(found.dialect).toBe('cursor');
  const contents = contentsOf(root, found, 'folder');
  expect(contents.skills.map((one) => one.name)).toEqual(['ship']);
  expect(contents.mcp).toEqual([{ name: 'docs', kind: 'stdio', target: 'npx docs-mcp' }]);
  expect(contents.skipped).toEqual(['rules/*.mdc', 'Cursor hooks']);
  asClaude(root, found, contents);
  expect(JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8'))).toEqual({ name: 'pstack', description: 'Playbooks', skills: ['./playbooks/ship'] });
  expect(JSON.parse(readFileSync(join(root, '.mcp.json'), 'utf8'))).toEqual({ mcpServers: { docs: { command: 'npx', args: ['docs-mcp'] } } });
  expect(existsSync(join(root, 'hooks/hooks.json'))).toBe(false);
});

test('a folder with only a SKILL.md is one skill', () => {
  const root = folder({ 'SKILL.md': '---\nname: solo\ndescription: One skill\n---\n' });
  expect(contentsOf(root, findManifest(root), 'solo').skills).toEqual([{ name: 'solo', description: 'One skill' }]);
});

test('plugin settings from Claude userConfig and Cursor variables become one form', () => {
  const claude = settingsSchemaOf({ dialect: 'claude', manifest: { name: 'x', userConfig: { API_KEY: { type: 'string', title: 'API key', sensitive: true, required: true }, REGION: { type: 'string', options: ['eu', 'us'], default: 'eu' } } } });
  expect(fieldsOf(claude, 'en').map((field) => [field.id, field.kind, field.required])).toEqual([['API_KEY', 'secret', true], ['REGION', 'choice', false]]);
  const cursor = settingsSchemaOf({ dialect: 'cursor', manifest: { name: 'y', variables: { properties: { TOKEN: { type: 'string', title: 'Token' } }, required: ['TOKEN'] } } });
  expect(fieldsOf(cursor, 'en').map((field) => [field.id, field.required])).toEqual([['TOKEN', true]]);
  expect(settingsSchemaOf({ dialect: 'claude', manifest: { name: 'z' } })).toBeNull();
});

test('the descriptive fields of Claude, Cursor and Codex manifests are read as they are', () => {
  const claude = describedOf({ name: 'a', author: { name: 'Team', email: 'x' }, homepage: 'https://docs.example.com/a', repository: 'https://github.com/team/a', license: 'MIT', keywords: ['review', 'git'] });
  expect(claude).toMatchObject({ author: 'Team', homepage: 'https://docs.example.com/a', repository: 'https://github.com/team/a', license: 'MIT', keywords: ['review', 'git'], logo: '' });
  const cursor = describedOf({ name: 'b', logo: './assets/logo.svg', repository: { url: 'git+https://github.com/team/b.git' } });
  expect(cursor).toMatchObject({ logo: 'file:assets/logo.svg', repository: 'https://github.com/team/b' });
  const codex = describedOf({ name: 'c', interface: { developerName: 'Lab', brandColor: '#1a73e8', longDescription: 'Long', websiteURL: 'https://lab.example', logo: 'https://raw.githubusercontent.com/lab/c/main/logo.png', screenshots: ['https://evil.example/x.png', 'shots/1.png'] } });
  expect(codex).toMatchObject({ author: 'Lab', brandColor: '#1a73e8', longDescription: 'Long', homepage: 'https://lab.example/', logo: 'https://raw.githubusercontent.com/lab/c/main/logo.png', screenshots: ['file:shots/1.png'] });
  expect(describedOf(null, { author: 'Owner' }).author).toBe('Owner');
  expect(describedOf({ logo: '/etc/passwd.png' }).logo).toBe('');
});
