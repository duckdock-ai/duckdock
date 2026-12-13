import type { Command } from 'commander';
import { interfaceUrl, say, serverUrl } from '../lib/env.js';
import { answers, api } from '../lib/http.js';
import { EXIT, hint, label, printJson, table, theme, wantsJson } from '../lib/output.js';

interface State { projects: { id: string; name: string }[]; tasks: { project_id: string; status: string; archived?: number | null }[] }
interface People { mode: string; people: { name: string; here: boolean }[] }
const COLUMNS: [string, string][] = [['running', 'Running'], ['ready', 'Queued'], ['review', 'Needs you'], ['blocked', 'Stopped'], ['backlog', 'Backlog'], ['done', 'Done']];

export function registerStatus(program: Command) {
  program.command('status').description('What DuckDock is doing: projects, tasks by state, people here').option('--json', 'Print JSON')
    .action(async (opts: { json?: boolean }) => {
      if (!await answers()) {
        if (wantsJson(opts)) printJson({ running: false, url: serverUrl() });
        else { console.log(`DuckDock does not answer at ${serverUrl()}.`); hint('Try', say('server status')); }
        process.exitCode = EXIT.failed;
        return;
      }
      const [state, people] = await Promise.all([api<State>('/state'), api<People>('/people')]);
      const projects = state.projects.map((p) => {
        const tasks = state.tasks.filter((t) => t.project_id === p.id && !t.archived);
        return { name: p.name, ...Object.fromEntries(COLUMNS.map(([id]) => [id, tasks.filter((t) => t.status === id).length])) } as { name: string } & Record<string, number>;
      });
      const here = people.people.filter((p) => p.here).map((p) => p.name);
      if (wantsJson(opts)) { printJson({ running: true, url: serverUrl(), interface: interfaceUrl(), access: people.mode, projects, here }); return; }
      label('DuckDock', `${theme.success('running')} · ${interfaceUrl()}`);
      label('Access', people.mode === 'shared' ? `open to people by invite · here now: ${here.join(', ') || 'nobody'}` : 'this machine only');
      console.log(projects.length ? `\n${table(['Project', ...COLUMNS.map(([, title]) => title)], projects.map((p) => [p.name, ...COLUMNS.map(([id]) => String(p[id] ?? 0))]))}` : '\nNo projects yet.');
      const waiting = projects.reduce((sum, p) => sum + (p.review ?? 0), 0);
      if (waiting) hint('Next', `${say('tasks <project> --status review')}   (${waiting} wait for your decision)`);
    });
}
