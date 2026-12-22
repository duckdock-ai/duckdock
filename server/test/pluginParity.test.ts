import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createConnection, deleteConnection } from '../src/db.js';
import { duckdock } from '../src/agents/adapters/duckdock/runtime.js';
import { calledSkill, skillText, withCalledSkill } from '../src/agents/adapters/pluginParts.js';
import { hooksConfig, hookHash } from '../src/agents/adapters/codexHooks.js';
import { codexRoles } from '../src/agents/adapters/codexTools.js';
import type { AgentEvent, RunSpec } from '../src/agents/adapters/types.js';
import { runPartsOf } from '../src/plugins/standard/runParts.js';
import { scriptedModel } from './kit/model.js';

const made: string[] = [];
const folder = (prefix: string) => { const one = mkdtempSync(join(tmpdir(), prefix)); made.push(one); return one; };
const plugin = folder('duckdock-parity-plugin-');
const data = folder('duckdock-parity-data-');
const work = folder('duckdock-parity-work-');
const log = join(folder('duckdock-parity-log-'), 'hooks.log');
const files: Record<string, string> = {
  '.claude-plugin/plugin.json': JSON.stringify({ name: 'kit' }),
  'skills/map/SKILL.md': '---\nname: map\ndescription: Map the code\narguments: [target, depth]\nargument-hint: ["target", "depth"]\n---\nMap $target to depth $depth ($ARGUMENTS[0], $1) with ${CLAUDE_PLUGIN_ROOT}/bin/map and ${CLAUDE_SKILL_DIR}/notes.md.',
  'commands/hello.md': '---\ndescription: Say hello\n---\nSay hello.',
  'agents/scanner.md': '---\nname: scanner\ndescription: |\n  Scans files\n  and counts them.\ntools: Read, Grep\n---\nYou scan the files under ${CLAUDE_PLUGIN_ROOT}.',
  'hooks/hooks.json': JSON.stringify({ hooks: {
    SessionStart: [{ hooks: [{ type: 'command', command: `printf 'start %s\\n' "$CLAUDE_PLUGIN_ROOT" >> ${log}; echo started-from-plugin` }] }],
    PostToolUse: [{ matcher: '^(Bash|exec)$', hooks: [{ type: 'command', command: `cat >> ${log}; echo >> ${log}; echo '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"post-hook-saw-the-shell"}}'` }] }],
    PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'echo writes are closed >&2; exit 2' }] }],
    Stop: [{ hooks: [{ type: 'command', command: `echo stop >> ${log}` }] }],
  } }),
};
for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(plugin, path)), { recursive: true }); writeFileSync(join(plugin, path), text); }
afterAll(() => { for (const one of made) rmSync(one, { recursive: true, force: true }); });

const parts = runPartsOf(plugin, data, {});

test('a plugin is read into the parts every runtime gets: skills, commands, agents, hooks with their matcher and variables', () => {
  expect(parts.skills.map((one) => [one.plugin, one.name, one.hint])).toEqual([['kit', 'map', 'target depth']]);
  expect(parts.commands.map((one) => one.name)).toEqual(['hello']);
  expect(parts.agents).toEqual([{ name: 'scanner', plugin: 'kit', description: 'Scans files\nand counts them.', prompt: `You scan the files under ${plugin}.`, tools: ['Read', 'Grep'] }]);
  expect(parts.hooks.map((one) => [one.event, one.matcher, one.env.CLAUDE_PLUGIN_ROOT])).toEqual([['SessionStart', '', plugin], ['PostToolUse', '^(Bash|exec)$', plugin], ['PreToolUse', 'Write', plugin], ['Stop', '', plugin]]);
});

test('a called skill gets its arguments and paths filled in the way the shared skill format says', () => {
  const [map] = parts.skills;
  if (!map) throw new Error('no skill');
  const text = skillText(map, { projectDir: work }, 'src 2');
  expect(text).toContain(`Base directory for this skill: ${join(plugin, 'skills', 'map')}`);
  expect(text).toContain(`Map src to depth 2 (src, 2) with ${plugin}/bin/map and ${join(plugin, 'skills', 'map')}/notes.md.`);
  const [hello] = parts.commands;
  if (!hello) throw new Error('no command');
  expect(skillText(hello, { projectDir: work }, 'world')).toEndWith('Say hello.\n\nARGUMENTS: world');
  expect(calledSkill('Please\n/kit:map src 2', parts)?.given).toBe('src 2');
  expect(calledSkill('/hello', parts)?.ref.name).toBe('hello');
  expect(calledSkill('/Users/me/file', parts)).toBeNull();
  expect(withCalledSkill('no call here', parts, { projectDir: work })).toBe('no call here');
});

test('on Codex the agents become roles and the hooks join DuckDock\'s guard with their own trust hash', () => {
  const scratch = folder('duckdock-parity-codex-');
  const roles = codexRoles(parts.agents, scratch);
  expect(roles[1]).toBe('agents.kit:scanner.description="Scans files\\nand counts them."');
  const roleFile = JSON.parse(roles[3]?.split('=').slice(1).join('=') ?? '""');
  expect(readFileSync(roleFile, 'utf8')).toBe(`developer_instructions = ${JSON.stringify(`You scan the files under ${plugin}.`)}\n`);
  const config = hooksConfig({ command: 'guard', timeout: 120 }, parts.hooks);
  expect(config).toContain('PreToolUse = [{ hooks = [{ type = "command", command = "guard", timeout = 120, onFailure = "block" }] }, { matcher = "Write", hooks = [');
  expect(config).toContain('PostToolUse = [{ matcher = "^(Bash|exec)$", hooks = [');
  expect(config).toContain(`export CLAUDE_PLUGIN_ROOT='${plugin}'`);
  const post = parts.hooks.find((one) => one.event === 'PostToolUse');
  if (!post) throw new Error('no hook');
  const command = `export ${Object.entries(post.env).map(([name, value]) => `${name}='${value}'`).join(' ')}; ${post.command}`;
  expect(config).toContain(`"/<session-flags>/config.toml:post_tool_use:0:0" = { trusted_hash = "${hookHash('post_tool_use', '^(Bash|exec)$', { type: 'command', command, timeout: 600, async: false })}" }`);
});

test('on DuckDock\'s own runtime the hooks fire, the plugin agent is callable and the called skill arrives filled in', async () => {
  const model = scriptedModel([
    { calls: [{ id: 'c1', name: 'Bash', args: JSON.stringify({ command: 'echo hi' }) }] },
    { calls: [{ id: 'c2', name: 'Write', args: JSON.stringify({ file_path: 'x.txt', content: 'x' }) }] },
    { calls: [{ id: 'c3', name: 'Agent', args: JSON.stringify({ subagent_type: 'kit:scanner', description: 'Scan', prompt: 'Count the files.' }) }] },
    { text: 'Scanned 3 files.' },
    { text: 'All done.' },
  ]);
  const connection = createConnection({ name: 'Parity', runtime: 'duckdock', auth: 'endpoint', base_url: model.url, models: 'm' });
  const spec: RunSpec = { cwd: work, prompt: '/kit:map src 2', systemPrompt: '', model: 'm', maxTurns: 10, sessionId: null, abort: new AbortController(), env: { PATH: process.env.PATH ?? '' }, tools: {}, guard: () => ({ allow: true }), connectionId: connection.id, pluginParts: parts };
  const events: AgentEvent[] = [];
  try { for await (const ev of duckdock.start(spec)) events.push(ev); } finally { model.stop(); deleteConnection(connection.id); }
  expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
  const asked = model.requests.map((one) => JSON.stringify(one.body));
  expect(asked[0]).toContain('started-from-plugin');
  expect(asked[0]).toContain('Map src to depth 2');
  expect(asked[1]).toContain('post-hook-saw-the-shell');
  expect(asked[2]).toContain('writes are closed');
  expect(existsSync(join(work, 'x.txt'))).toBe(false);
  expect(asked[3]).toContain(`You scan the files under ${plugin}.`);
  expect(asked[3]).toContain('Count the files.');
  expect(asked[4]).toContain('Scanned 3 files.');
  const heard = readFileSync(log, 'utf8');
  expect(heard).toContain(`start ${plugin}`);
  expect(heard).toContain('"hook_event_name":"PostToolUse","tool_name":"Bash"');
  expect(heard).toContain('stop');
});

function pluginWith(name: string, extra: Record<string, string>): string {
  const root = folder(`duckdock-parity-${name}-`);
  for (const [path, text] of Object.entries({ '.claude-plugin/plugin.json': JSON.stringify({ name }), ...extra })) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  return root;
}
async function startOn(root: string, prompt: string, turns: Parameters<typeof scriptedModel>[0]): Promise<{ events: AgentEvent[]; asked: string[] }> {
  const model = scriptedModel(turns);
  const connection = createConnection({ name: 'Parity', runtime: 'duckdock', auth: 'endpoint', base_url: model.url, models: 'm' });
  const spec: RunSpec = { cwd: work, prompt, systemPrompt: '', model: 'm', maxTurns: 10, sessionId: null, abort: new AbortController(), env: { PATH: process.env.PATH ?? '' }, tools: {}, guard: () => ({ allow: true }), connectionId: connection.id, pluginParts: runPartsOf(root, data, {}) };
  const events: AgentEvent[] = [];
  try { for await (const ev of duckdock.start(spec)) events.push(ev); } finally { model.stop(); deleteConnection(connection.id); }
  return { events, asked: model.requests.map((one) => JSON.stringify(one.body)) };
}

test('a skill argument named with characters a pattern would read fills in as plain text', async () => {
  const root = pluginWith('odd', { 'skills/s/SKILL.md': '---\nname: s\ndescription: x\narguments: ["file(", "b"]\n---\nUse $file( and $b' });
  const { events, asked } = await startOn(root, '/odd:s one two', [{ text: 'Done.' }]);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
  expect(asked[0]).toContain('Use one and two');
});

test('a prompt a plugin hook stops still ends the session: SessionEnd fires', async () => {
  const ended = join(folder('duckdock-parity-ended-'), 'ended.log');
  const root = pluginWith('stopper', { 'hooks/hooks.json': JSON.stringify({ hooks: {
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo not this prompt >&2; exit 2' }] }],
    SessionEnd: [{ hooks: [{ type: 'command', command: `echo ended >> ${ended}` }] }],
  } }) });
  const { events } = await startOn(root, 'Do the work', [{ text: 'Done.' }]);
  expect(events.at(-1)).toMatchObject({ type: 'finished', ok: false });
  expect(existsSync(ended) ? readFileSync(ended, 'utf8') : '').toContain('ended');
});
