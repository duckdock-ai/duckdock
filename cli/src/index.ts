import { Command, CommanderError } from 'commander';
import { banner, bannerFits } from './lib/banner.js';
import { registerBackup } from './commands/backup.js';
import { registerCommands } from './commands/commands.js';
import { registerCompletion } from './commands/completion.js';
import { registerConfig } from './commands/config.js';
import { registerDashboard } from './commands/dashboard.js';
import { registerDoctor } from './commands/doctor.js';
import { registerLink } from './commands/link.js';
import { registerPlugins } from './commands/plugins.js';
import { registerProcess } from './commands/process.js';
import { registerLogs } from './commands/logs.js';
import { registerServer } from './commands/server.js';
import { registerSetup } from './commands/setup.js';
import { registerStatus } from './commands/status.js';
import { registerUpdate } from './commands/update.js';
import { registerUsers } from './commands/users.js';
import { COMMAND, say, useProfile } from './lib/env.js';
import { version } from './lib/version.js';
import { registerChat, chatHere } from './commands/chat.js';
import { registerHere } from './commands/here.js';
import { registerAcp } from './commands/acp.js';
import { EXIT, fail, theme } from './lib/output.js';
import { registerRemote, remoteNote } from './lib/remote.js';

const EXAMPLES: [string, string][] = [
  ['', 'Talk to the lead agent of this project, here in the terminal'],
  ['here', 'Work with one agent directly in this folder'],
  ['acp', 'Let an editor that speaks the Agent Client Protocol use an agent in a folder'],
  ['setup', 'First time here: check the machine, start DuckDock, verify the agent connection'],
  ['server install', 'Run DuckDock in the background, from login on'],
  ['status', 'What every project is doing'],
  ['doctor --fix', 'Find what is wrong on this machine and put it right'],
  ['logs --follow', "Watch DuckDock's log"],
  ['task create --project myproject --title "…" --start', 'Give the agents a task'],
  ['commands task', 'Every command about tasks; run one with `run`'],
  ['users invite --role member', 'Let a colleague in'],
  ['backup create --verify', 'An archive of the database and files'],
  ['process check', 'Check the process files of this repository, as CI does'],
];
const LOCAL = [registerChat, registerHere, registerAcp, registerSetup, registerServer, registerStatus, registerLogs, registerDoctor, registerConfig, registerBackup, registerUsers, registerPlugins, registerCommands, registerDashboard, registerUpdate, registerLink, registerCompletion, registerProcess];


const BANNER_ON = ['', 'setup', 'help'];

let live = false;
const bare = (argv: string[]) => argv.every((word, at) => word === '--no-color' || word === '--profile' || argv[at - 1] === '--profile');

async function main(argv: string[]) {
  const at = argv.indexOf('--profile');
  if (at >= 0) useProfile(argv[at + 1] ?? '');
  const program = new Command(COMMAND).description('DuckDock: a control room for AI coding agents')
    .option('--profile <name>', 'Use the DuckDock kept in ~/.duckdock-<name>').option('--no-color', 'No colour in the output')
    .version(`DuckDock ${version()}`, '-V, --version').enablePositionalOptions().showSuggestionAfterError().exitOverride()
    .configureHelp({ sortSubcommands: true, sortOptions: true })
    .configureOutput({ writeErr: (text) => process.stderr.write(text.replace(/^error: /, '')) });
  for (const register of LOCAL) register(program);
  live = await registerRemote(program);
  if (live && bare(argv) && chatHere()) { await program.parseAsync(['chat'], { from: 'user' }); return; }
  program.addHelpText('after', `\n${theme.heading('Examples:')}\n${EXAMPLES.map(([cmd, what]) => `  ${theme.command(say(cmd))}\n    ${theme.muted(what)}`).join('\n')}${live ? '' : `\n\n${remoteNote()}`}`);
  if (BANNER_ON.includes(argv.find((word) => !word.startsWith('-')) ?? '') && bannerFits(argv)) console.log(`${banner(version())}\n`);
  await program.parseAsync(argv, { from: 'user' });
}

const argv = process.argv.slice(2);
main(argv).catch((e: unknown) => {
  if (e instanceof CommanderError) { process.exitCode = e.exitCode === 0 ? EXIT.ok : EXIT.failed; if (e.exitCode !== 0) console.error(e.code === 'commander.unknownCommand' && !live ? `${remoteNote()}\n${theme.muted('Try:')} ${theme.command(say('server status'))}` : `${theme.muted('Try:')} ${theme.command(say('--help'))}`); return; }
  process.exitCode = fail(e, argv.includes('--json'), argv.includes('--debug') || process.env.DUCKDOCK_DEBUG === '1');
});
