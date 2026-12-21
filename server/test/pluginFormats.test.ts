import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { asClaude, contentsOf, findManifest, settingsSchemaOf, type HookLine } from '../src/plugins/standard/formats.js';
import { fieldsOf } from '../src/platform/fields.shared.js';
import { describedOf } from '../src/plugins/described.js';

const made: string[] = [];
const shownHook = ({ event, matcher, command }: HookLine) => ({ event, matcher, command });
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
  expect(contents.hooks.map(shownHook)).toEqual([{ event: 'PreToolUse', matcher: 'Bash', command: '${CLAUDE_PLUGIN_ROOT}/check.sh' }]);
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

test('a description written as a YAML block is read whole, and a list hint stays a list', () => {
  const root = folder({
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'mapper' }),
    'agents/scanner.md': '---\nname: scanner\ndescription: |\n  Scans the project files\n  and lists them.\nmodel: inherit\n---\nYou scan.',
    'skills/map/SKILL.md': '---\nname: map\ndescription: >\n  Builds a map\n  of the code.\nargument-hint: ["path"]\n---\nMap $ARGUMENTS',
  });
  const contents = contentsOf(root, findManifest(root), 'mapper');
  expect(contents.agents).toEqual([{ name: 'scanner', description: 'Scans the project files\nand lists them.' }]);
  expect(contents.skills).toEqual([{ name: 'map', description: 'Builds a map of the code.' }]);
});

test('a skills path that names the default folder lists each skill once', () => {
  const root = folder({
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'graph', skills: ['./skills/'] }),
    'skills/graph/SKILL.md': '---\nname: graph\ndescription: Graph it\n---\n',
  });
  expect(contentsOf(root, findManifest(root), 'graph').skills).toEqual([{ name: 'graph', description: 'Graph it' }]);
});

test('a hook keeps the matcher it runs for', () => {
  const root = folder({
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'watch' }),
    'hooks/hooks.json': JSON.stringify({ hooks: { PostToolUse: [{ matcher: '^(Bash|exec)$', hooks: [{ type: 'command', command: 'node after.mjs' }] }], SessionStart: [{ hooks: [{ type: 'command', command: 'node start.mjs' }] }] } }),
  });
  expect(contentsOf(root, findManifest(root), 'watch').hooks.map(shownHook)).toEqual([
    { event: 'PostToolUse', matcher: '^(Bash|exec)$', command: 'node after.mjs' },
    { event: 'SessionStart', matcher: '', command: 'node start.mjs' },
  ]);
});

test('skills and agents named by a folder or a glob in the manifest are all found', () => {
  const root = folder({
    '.cursor-plugin/plugin.json': JSON.stringify({ name: 'kit', skills: './kit/skills/', agents: ['./kit/agents/', './extra/*.md'] }),
    'kit/skills/one/SKILL.md': '---\nname: one\ndescription: First\n---\n',
    'kit/agents/reader.md': '---\nname: reader\ndescription: Reads\n---\n',
    'extra/writer.md': '---\nname: writer\ndescription: Writes\n---\n',
    'extra/notes.txt': 'not an agent',
  });
  const contents = contentsOf(root, findManifest(root), 'kit');
  expect(contents.skills.map((one) => one.name)).toEqual(['one']);
  expect(contents.agents.map((one) => one.name).sort()).toEqual(['reader', 'writer']);
  asClaude(root, findManifest(root), contents);
  expect(JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8')).agents).toEqual(['./kit/agents/reader.md', './extra/writer.md']);
  const globbed = folder({
    '.cursor-plugin/plugin.json': JSON.stringify({ name: 'kit', skills: 'packs/*/skills' }),
    'packs/a/skills/alpha/SKILL.md': '---\nname: alpha\ndescription: A\n---\n',
    'packs/b/skills/beta/SKILL.md': '---\nname: beta\ndescription: B\n---\n',
  });
  expect(contentsOf(globbed, findManifest(globbed), 'kit').skills.map((one) => one.name).sort()).toEqual(['alpha', 'beta']);
});

test('a glob never reaches outside the plugin folder', () => {
  const root = folder({ '.cursor-plugin/plugin.json': JSON.stringify({ name: 'kit', agents: ['../*/*.md', '/etc/*'] }) });
  expect(contentsOf(root, findManifest(root), 'kit').agents).toEqual([]);
});

test('an Antigravity plugin is read from its own folder, with folder agents, root hooks and mcp_config.json', () => {
  const root = folder({
    'plugin.json': JSON.stringify({ name: 'root-name' }),
    '.antigravity-plugin/plugin.json': JSON.stringify({ name: 'grav', description: 'Gravity' }),
    'skills/fly/SKILL.md': '---\nname: fly\ndescription: Fly\n---\n',
    'agents/pilot.md': '---\ndescription: Pilots\n---\n',
    'agents/navigator/agent.md': '---\ndescription: Navigates\n---\n',
    'hooks.json': JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] } }),
    'mcp_config.json': JSON.stringify({ mcpServers: { maps: { command: 'maps-mcp' } } }),
  });
  const found = findManifest(root);
  expect(found.dialect).toBe('antigravity');
  const contents = contentsOf(root, found, 'folder');
  expect([contents.name, contents.skills.map((one) => one.name), contents.agents.map((one) => one.name).sort()]).toEqual(['grav', ['fly'], ['navigator', 'pilot']]);
  expect(contents.hooks.map(shownHook)).toEqual([{ event: 'SessionStart', matcher: '', command: 'echo hi' }]);
  expect(contents.mcp).toEqual([{ name: 'maps', kind: 'stdio', target: 'maps-mcp' }]);
  asClaude(root, found, contents);
  const claude = JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8'));
  expect([claude.hooks, [...claude.agents].sort()]).toEqual(['./hooks.json', ['./agents/navigator/agent.md', './agents/pilot.md']]);
});

test('a Copilot CLI plugin is read from .github/plugin, and its .agent.md files keep their names', () => {
  const root = folder({
    '.github/plugin/plugin.json': JSON.stringify({ name: 'pilot', agents: 'team/' }),
    'team/reviewer.agent.md': '---\ndescription: Reviews\n---\n',
  });
  const found = findManifest(root);
  expect(found.dialect).toBe('copilot');
  expect(contentsOf(root, found, 'pilot').agents).toEqual([{ name: 'reviewer', description: 'Reviews' }]);
});

test('a folder with only .copilot-plugin is not taken for a Copilot plugin: neither Copilot CLI nor VS Code reads that path', () => {
  const root = folder({ '.copilot-plugin/plugin.json': JSON.stringify({ name: 'guess' }) });
  expect(findManifest(root).dialect).toBe('bare');
});

test('a root plugin.json without the Agent Plugins schema is a Copilot plugin, with its hooks in a root hooks.json', () => {
  const root = folder({
    'plugin.json': JSON.stringify({ name: 'pilot' }),
    'skills/fly/SKILL.md': '---\nname: fly\ndescription: Fly\n---\n',
    'hooks.json': JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] } }),
  });
  const found = findManifest(root);
  expect(found.dialect).toBe('copilot');
  const contents = contentsOf(root, found, 'folder');
  expect([contents.name, contents.skills.map((one) => one.name), contents.hooks.map((one) => one.command)]).toEqual(['pilot', ['fly'], ['echo hi']]);
});

test('a plugin with a Claude manifest and an Antigravity one is read as Claude, and its own Claude manifest is kept', () => {
  const claude = { name: 'both', version: '2.0.0', hooks: './hooks/extra.json' };
  const root = folder({
    '.claude-plugin/plugin.json': JSON.stringify(claude),
    '.antigravity-plugin/plugin.json': JSON.stringify({ name: 'both', version: '1.0.0' }),
  });
  const found = findManifest(root);
  expect(found.dialect).toBe('claude');
  asClaude(root, found, contentsOf(root, found, 'both'));
  expect(JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8'))).toEqual(claude);
});
