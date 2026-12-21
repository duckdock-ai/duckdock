import type { ToolSpec } from './types.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { namespaced, type PluginAgent, type SkillRef } from './pluginParts.js';
export interface CodexTools { args: string[]; env: Record<string, string> }

const SERVER_NAME = /[^A-Za-z0-9_-]/g;
const ENV_NAME = /[^A-Z0-9_]/g;
const HEADER_ENV = 'DUCKDOCK_MCP_';

const quoted = (value: string) => JSON.stringify(value);
const table = (map: Record<string, string>) => `{ ${Object.entries(map).map(([key, value]) => `${quoted(key)} = ${quoted(value)}`).join(', ')} }`;
const list = (values: string[]) => `[${values.map(quoted).join(', ')}]`;

function serverFields(name: string, spec: ToolSpec, env: Record<string, string>): [string, string][] {
  if ('url' in spec) {
    const headers = Object.entries(spec.headers).map(([header, value], index): [string, string] => {
      const variable = `${HEADER_ENV}${name}_${index}`.toUpperCase().replace(ENV_NAME, '_');
      env[variable] = value;
      return [header, variable];
    });
    return [['url', quoted(spec.url)], ...(headers.length ? [['env_http_headers', table(Object.fromEntries(headers))] as [string, string]] : [])];
  }
  const own = Object.entries(spec.env ?? {}).filter(([key, value]) => process.env[key] !== value);
  for (const [key, value] of own) env[key] = value;
  return [['command', quoted(spec.command)], ['args', list(spec.args)], ...(own.length ? [['env_vars', list(own.map(([key]) => key))] as [string, string]] : [])];
}

export function codexTools(tools: Record<string, ToolSpec>): CodexTools {
  const env: Record<string, string> = {};
  const args = Object.entries(tools).flatMap(([name, spec]) => {
    const key = `mcp_servers.${name.replace(SERVER_NAME, '_')}`;
    return serverFields(name, spec, env).flatMap(([field, value]) => ['-c', `${key}.${field}=${value}`]);
  });
  return { args, env };
}

const ROLE_KEY = /\./g;
const ROLES = 'plugin-agents';
const ROLE_FILE = '.toml';

export function codexRoles(agents: PluginAgent[], scratch: string): string[] {
  if (!agents.length) return [];
  mkdirSync(join(scratch, ROLES), { recursive: true });
  return agents.flatMap((agent, at) => {
    const name = namespaced(agent).replace(ROLE_KEY, '-');
    const file = join(scratch, ROLES, `${at}${ROLE_FILE}`);
    writeFileSync(file, `developer_instructions = ${quoted(agent.prompt || agent.description || name)}\n`);
    return ['-c', `agents.${name}.description=${quoted(agent.description || name)}`, '-c', `agents.${name}.config_file=${quoted(file)}`];
  });
}

export function skillsText(skills: SkillRef[]): string {
  if (!skills.length) return '';
  return ['Skills from plugins. When a task fits one, read its file and follow it:', ...skills.map((skill) => `- ${namespaced(skill)}: ${skill.description} (${skill.path})`)].join('\n');
}
