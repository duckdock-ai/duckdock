import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Command } from 'commander';
import { runCommand, state } from '../chat/client.js';
import { root, say } from '../lib/env.js';
import { EXIT, hint, printJson, wantsJson } from '../lib/output.js';
import { chosenProject } from './chat.js';

interface Item { area: string; name: string; act: string; widens: string[]; shared: { id: string; name: string }[] }
interface Plan { items: Item[]; refused: { item: Item; message: string } | null; unchecked: string[] }

const folderOf = (given: string | undefined) => resolve(given ?? process.cwd());
const projectFor = async (wanted: string | undefined) => chosenProject((await state()).projects, wanted, false);

function printPlan(plan: Plan) {
  if (!plan.items.length) console.log('The process in the files is the same as in DuckDock.');
  for (const one of plan.items) console.log(`${one.act} ${one.area} ${one.name}${one.widens.length ? `  widens: ${one.widens.join('; ')}` : ''}${one.shared.length ? `  also changes: ${one.shared.map((p) => p.name).join(', ')}` : ''}`);
  for (const line of plan.unchecked) console.log(`not checked here: ${line}`);
  if (plan.refused) console.error(`refused: ${plan.refused.item.area} ${plan.refused.item.name}: ${plan.refused.message}`);
}

export function registerProcess(program: Command) {
  const group = program.command('process').description('The process of a project kept as files in its repository: export, check and import');
  group.command('export').description('Write the process of a project into a folder, under .duckdock').argument('[folder]', 'Where to write; the current folder unless given')
    .option('--project <name>', 'The project, by name or id; the one of the current folder unless given').option('--json', 'Print JSON')
    .action(async (folder: string | undefined, opts: { project?: string; json?: boolean }) => {
      const project = await projectFor(opts.project);
      const { files } = await runCommand<{ files: Record<string, string> }>('process_file.export', { project_id: project.id });
      const into = folderOf(folder);
      for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(into, path)), { recursive: true }); writeFileSync(join(into, path), text); }
      if (wantsJson(opts)) { printJson({ ok: true, files: Object.keys(files) }); return; }
      console.log(Object.keys(files).join('\n'));
      hint('Next', say('process check'));
    });
  group.command('check').description('Check the process files of a folder in a new, empty DuckDock, as CI does: the schema and every check of an import; exits 1 on a refusal').argument('[folder]', 'The folder that holds .duckdock; the current folder unless given')
    .action((folder: string | undefined) => {
      const ran = spawnSync(process.execPath, [join(root, 'scripts', 'process-check.ts'), folderOf(folder)], { stdio: 'inherit' });
      process.exitCode = ran.status === 0 ? EXIT.ok : EXIT.failed;
    });
  group.command('import').description('Import the process files of a folder into a project. Without --apply it only shows the plan').argument('[folder]', 'The folder that holds .duckdock; the current folder unless given')
    .option('--project <name>', 'The project, by name or id; the one of the current folder unless given').option('--apply', 'Change the project; without it nothing changes')
    .option('--also <ids>', 'Ids of other projects, separated by commas, that a shared pipeline or agent may change too').option('--json', 'Print JSON')
    .action(async (folder: string | undefined, opts: { project?: string; apply?: boolean; also?: string; json?: boolean }) => {
      const project = await projectFor(opts.project);
      const plan = await runCommand<Plan>('process_file.import', { project_id: project.id, folder: folderOf(folder), dry: opts.apply !== true, also: (opts.also ?? '').split(',').map((id) => id.trim()).filter(Boolean) });
      if (wantsJson(opts)) printJson({ ok: plan.refused === null, ...plan }); else printPlan(plan);
      if (plan.refused) process.exitCode = EXIT.failed;
      else if (opts.apply !== true && plan.items.length) hint('Next', say('process import --apply'));
    });
}
