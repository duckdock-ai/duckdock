import { createInterface } from 'node:readline';
import type { Command } from 'commander';
import { acpAgent } from '../here/acp.js';

interface AcpFlags { runtime?: string; model?: string }

export function registerAcp(program: Command) {
  program.command('acp').description('Speak the Agent Client Protocol over stdin and stdout, so an editor can work with a DuckDock agent in a folder')
    .option('--runtime <id>', 'claude-code, codex or duckdock (default: the agent\'s own)')
    .option('--model <id>', 'The model for the sessions (default: the agent\'s or the connection\'s)')
    .action(async (flags: AcpFlags) => {
      const agent = acpAgent((message) => { process.stdout.write(`${JSON.stringify(message)}\n`); }, { ...(flags.runtime ? { runtime: flags.runtime } : {}), ...(flags.model ? { model: flags.model } : {}) });
      const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
      lines.on('line', (line) => { void agent.receive(line); });
      await new Promise<void>((resolve) => { lines.once('close', resolve); });
      agent.close();
    });
}
