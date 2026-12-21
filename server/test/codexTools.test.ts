import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexTools, skillsText } from '../src/agents/adapters/codexTools.js';
import { runPartsOf } from '../src/plugins/standard/runParts.js';

test('MCP servers reach Codex as config overrides with secrets only in the environment', () => {
  const { args, env } = codexTools({
    docs: { type: 'http', url: 'https://docs.example/mcp', headers: { Authorization: 'Bearer s3cret' } },
    'my tool': { command: 'node', args: ['server.js', '--port', '1'], env: { API_KEY: 'k1' } },
  });
  expect(args).toEqual([
    '-c', 'mcp_servers.docs.url="https://docs.example/mcp"',
    '-c', 'mcp_servers.docs.env_http_headers={ "Authorization" = "DUCKDOCK_MCP_DOCS_0" }',
    '-c', 'mcp_servers.my_tool.command="node"',
    '-c', 'mcp_servers.my_tool.args=["server.js", "--port", "1"]',
    '-c', 'mcp_servers.my_tool.env_vars=["API_KEY"]',
  ]);
  expect(args.join(' ')).not.toContain('s3cret');
  expect(env).toEqual({ DUCKDOCK_MCP_DOCS_0: 'Bearer s3cret', API_KEY: 'k1' });
  expect(skillsText([])).toBe('');
});

test('a plugin gives its skills with their files and its MCP servers with placeholders filled', () => {
  const folder = mkdtempSync(join(tmpdir(), 'plugin-'));
  mkdirSync(join(folder, '.claude-plugin'));
  mkdirSync(join(folder, 'skills', 'tidy'), { recursive: true });
  writeFileSync(join(folder, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'kit' }));
  writeFileSync(join(folder, 'skills', 'tidy', 'SKILL.md'), '---\nname: tidy\ndescription: Tidy imports\n---\nSort.\n');
  writeFileSync(join(folder, '.mcp.json'), JSON.stringify({ mcpServers: { kit: { command: '${CLAUDE_PLUGIN_ROOT}/bin/serve', args: ['--data', '${CLAUDE_PLUGIN_DATA}'], env: { KEY: '${user_config.API_KEY}', MODE: '${KIT_MODE:-fast}' } } } }));
  const parts = runPartsOf(folder, '/data/kit', { API_KEY: 'k9' });
  expect(parts.skills).toEqual([{ name: 'tidy', description: 'Tidy imports', path: join(folder, 'skills', 'tidy', 'SKILL.md'), hint: '', plugin: 'kit', root: folder, data: '/data/kit' }]);
  expect(parts.mcp.kit).toEqual({ command: `${folder}/bin/serve`, args: ['--data', '/data/kit'], env: { KEY: 'k9', MODE: 'fast' } });
});
