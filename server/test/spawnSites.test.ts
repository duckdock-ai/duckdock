import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(import.meta.dirname, '..', 'src');
const SPAWNS = /node:child_process|Bun\.spawn/;

const AGENT_CODE = 'runs what an agent asked for or wrote, so it goes through the guard and the sandbox of the run';
const KNOWN: Record<string, string> = {
  'agents/adapters/duckdock/shellTool.ts': AGENT_CODE,
  'agents/adapters/duckdock/bwrapRun.ts': 'the bubblewrap runner of the sandbox itself',
  'agents/adapters/duckdock/linuxSandbox.ts': 'probes whether bubblewrap runs',
  'agents/adapters/duckdock/pluginHooks.ts': 'command hooks of a plugin the person installed and turned on, started through commandOf, the same confinement as the agent shell of the run',
  'agents/adapters/duckdock/ripgrep.ts': 'search for the file tools: a fixed program with arguments, no shell, no config',
  'agents/adapters/codex.ts': 'starts the agent runtime itself',
  'agents/adapters/claude.ts': 'starts Claude Code through a place other than this machine',
  'places/relay.ts': 'docker exec of the relay into a container place, with fixed arguments',
  'processes/processes.ts': AGENT_CODE,
  'models/lsp.ts': AGENT_CODE,
  'platform/shell.ts': 'runs programs for the operator and git of DuckDock itself (gitRun.ts, with repository hooks off in task copies); checks reach it only through the confinement of the project',
  'platform/git.ts': 'git merge-tree of DuckDock itself',
  'projects/linked.ts': 'git reads of a linked project',
  'projects/sources.ts': 'git and gh to read where a project comes from',
  'services/hostCommands.ts': 'gh and other host programs with fixed arguments',
  'platform/machine.ts': 'vm_stat, sysctl, nvidia-smi and PowerShell Get-CimInstance for the memory and the graphics of the machine, fixed arguments',
  'local/archive.ts': 'tar unpacks a pinned engine archive after its sha256 is checked, into a fresh folder that is then checked for links leaving it',
  'local/server.ts': 'runs the installed engine as the local model server, without the keys of DuckDock\'s environment, held as a child the server stops',
  'local/engine.ts': 'runs llama-server --version of an engine just unpacked from a pinned archive, without the keys of DuckDock\'s environment',
  'agents/connections.ts': 'version and sign-in checks of agent programs',
  'people/auth.ts': 'sign-in programs the operator starts',
  'knowledge/skillInstall.ts': 'git clone of a skill the operator installs',
  'platform/gitRun.ts': 'git reads as bytes with fixed arguments and an optional list on standard input (blobs of the base branch for the documents index and the project map), which the text runner cannot carry',
  'plugins/standard/upload.ts': 'converts a file the person uploaded',
  'platform/serverStop.ts': 'taskkill /T /F on a process tree the server ends (a held program, an agent shell, a left shell, a background process), on Windows only, with fixed arguments',
  'platform/processStarted.ts': 'reads the start time of a process, with ps or on Windows with PowerShell Get-Process, fixed arguments and a number for the pid',
  'platform/opener.ts': 'opens the owner-only sign-in page in the default browser, or a task working copy for the person at the machine, with open, xdg-open or rundll32 and a fixed file address',
  'admin/startAtLogin.ts': 'launchctl, systemctl --user, schtasks, taskkill and wscript to start DuckDock at login, with fixed arguments and the files DuckDock wrote',
};

function sourcesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? sourcesUnder(path) : name.endsWith('.ts') ? [path] : [];
  });
}

test('every place that starts a process is known, so a new one cannot slip past the guard unseen', () => {
  const found = sourcesUnder(SRC).filter((path) => SPAWNS.test(readFileSync(path, 'utf8'))).map((path) => relative(SRC, path)).sort();
  expect(found).toEqual(Object.keys(KNOWN).sort());
});

test('the places that run agent code start only what the guard and the sandbox prepared', () => {
  const text = (path: string) => readFileSync(join(SRC, path), 'utf8');
  expect(text('processes/processes.ts')).toContain('spawn(launched.file, launched.args');
  expect(text('processes/processes.ts')).not.toMatch(/spawn\(SHELL/);
  expect(text('models/lsp.ts')).toContain('confinedProgram(command, args, isolation)');
  expect(text('agents/adapters/duckdock/shellTool.ts')).toContain('const how = commandOf(place, command);');
  expect(text('flows/stepPolicy.ts')).toContain('preparedCommand(command, { confinement');
});
