import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { m } from './i18n.js';

const Settings = z.object({ DUCKDOCK_SERVER_FILES: z.string().min(1).optional() });
const AGENT_SDK = '@anthropic-ai/claude-agent-sdk';

export const SERVER_FILES = Settings.parse(process.env).DUCKDOCK_SERVER_FILES ?? fileURLToPath(new URL('../..', import.meta.url));

export const packageFolder = (name: string, from = SERVER_FILES): string => dirname(Bun.resolveSync(`${name}/package.json`, from));

const agentBinaryPackages = (): string[] => {
  const own = `${AGENT_SDK}-${process.platform}-${process.arch}`;
  return process.platform === 'linux' ? [own, `${own}-musl`] : [own];
};

function resolvedOrNull(name: string, from: string): string | null {
  try { return packageFolder(name, from); } catch { return null; }
}

function findClaudeCode(): string {
  const sdk = packageFolder(AGENT_SDK);
  const binary = process.platform === 'win32' ? 'claude.exe' : 'claude';
  for (const name of agentBinaryPackages()) {
    const folder = resolvedOrNull(name, sdk);
    if (folder && existsSync(join(folder, binary))) return join(folder, binary);
  }
  throw new Error(m().claudeCodeMissing(sdk));
}

let claudeCode: string | null = null;
export function claudeCodeExecutable(): string {
  claudeCode ??= findClaudeCode();
  return claudeCode;
}
