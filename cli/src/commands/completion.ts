import { COMMAND, say } from '../lib/env.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { Command } from 'commander';
import { Expected } from '../lib/output.js';

const SHELLS = ['zsh', 'bash', 'fish'] as const;
type Shell = (typeof SHELLS)[number];
const MARK = '# DuckDock completion';
const PROFILE: Record<Shell, () => string> = {
  zsh: () => join(process.env.ZDOTDIR ?? homedir(), '.zshrc'),
  bash: () => join(homedir(), '.bashrc'),
  fish: () => join(homedir(), '.config', 'fish', 'config.fish'),
};

function tree(program: Command): Record<string, string[]> {
  const out: Record<string, string[]> = { '': program.commands.map((c) => c.name()) };
  for (const c of program.commands) if (c.commands.length) out[c.name()] = c.commands.map((s) => s.name());
  return out;
}
const SCRIPTS: Record<Shell, (t: Record<string, string[]>) => string> = {
  zsh: (t) => `${MARK}\n_${COMMAND}() {\n  local -a words_at\n  case "\${words[2]}" in\n${Object.entries(t).filter(([k]) => k).map(([k, v]) => `    ${k}) words_at=(${v.join(' ')}) ;;`).join('\n')}\n    *) words_at=() ;;\n  esac\n  if (( CURRENT == 2 )); then compadd ${(t[''] ?? []).join(' ')}; elif (( CURRENT == 3 )); then compadd $words_at; fi\n}\ncompdef _${COMMAND} ${COMMAND}\n`,
  bash: (t) => `${MARK}\n_${COMMAND}() {\n  local cur="\${COMP_WORDS[COMP_CWORD]}" list=""\n  if [ "$COMP_CWORD" -eq 1 ]; then list="${(t[''] ?? []).join(' ')}"; elif [ "$COMP_CWORD" -eq 2 ]; then\n    case "\${COMP_WORDS[1]}" in\n${Object.entries(t).filter(([k]) => k).map(([k, v]) => `      ${k}) list="${v.join(' ')}" ;;`).join('\n')}\n    esac\n  fi\n  COMPREPLY=($(compgen -W "$list" -- "$cur"))\n}\ncomplete -F _${COMMAND} ${COMMAND}\n`,
  fish: (t) => `${MARK}\ncomplete -c ${COMMAND} -f\ncomplete -c ${COMMAND} -n __fish_use_subcommand -a "${(t[''] ?? []).join(' ')}"\n${Object.entries(t).filter(([k]) => k).map(([k, v]) => `complete -c ${COMMAND} -n "__fish_seen_subcommand_from ${k}" -a "${v.join(' ')}"`).join('\n')}\n`,
};

export function registerCompletion(program: Command) {
  program.command('completion').description('Generate a shell completion script')
    .option('-s, --shell <shell>', `One of: ${SHELLS.join(', ')}`).option('-i, --install', "Add it to the shell's profile")
    .action((opts: { shell?: string; install?: boolean }) => {
      const wanted = opts.shell ?? basename(process.env.SHELL ?? '');
      const shell = SHELLS.find((s) => s === wanted);
      if (!shell) throw new Expected(`Completion is made for ${SHELLS.join(', ')}; "${wanted}" is not one of them.`, [say('completion --shell zsh')]);
      const script = SCRIPTS[shell](tree(program));
      if (!opts.install) { process.stdout.write(script); return; }
      const file = PROFILE[shell]();
      if (existsSync(file) && readFileSync(file, 'utf8').includes(MARK)) { console.log(`Completion is already in ${file}.`); return; }
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `\n${script}`);
      console.log(`Added to ${file}. Open a new terminal to use it.`);
    });
}
