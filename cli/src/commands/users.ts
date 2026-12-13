import type { Command } from 'commander';
import { interfaceUrl } from '../lib/env.js';
import { api } from '../lib/http.js';
import { printJson, table, wantsJson } from '../lib/output.js';

interface Role { id: string; name: string }
interface Person { id: string; name: string; role: string; last_seen: number; disabled: number; pending: number; here: boolean; presence: string }
const stateOf = (p: Person) => (p.pending ? 'waits to be let in' : p.disabled ? 'shut out' : p.presence === 'active' ? 'here now' : p.presence === 'idle' ? 'away' : '');
interface People { mode: string; roles: Role[]; people: Person[]; invites: { id: string; role: string; note: string; expires: number }[] }
const ISO_MINUTE_CHARS = 16;
const when = (at: number) => (at ? new Date(at).toISOString().slice(0, ISO_MINUTE_CHARS).replace('T', ' ') : '—');

export function registerUsers(program: Command) {
  const users = program.command('users').description('People of this DuckDock: list, invite, let in, change a role, remove');
  users.command('list').description('People, their roles and who is here now').option('--json', 'Print JSON')
    .action(async (opts: { json?: boolean }) => {
      const people = await api<People>('/people');
      if (wantsJson(opts)) { printJson(people); return; }
      if (people.mode !== 'shared') { console.log('This DuckDock is not open to people: there is one operator on this machine and nobody signs in.'); return; }
      console.log(people.people.length ? table(['ID', 'Name', 'Role', 'State', 'Last seen'], people.people.map((p) => [p.id, p.name, p.role, stateOf(p), when(p.last_seen)])) : 'No people yet.');
      if (people.invites.length) console.log(`\n${table(['Invite', 'Role', 'For', 'Valid until'], people.invites.map((i) => [i.id, i.role, i.note, when(i.expires)]))}`);
    });
  users.command('invite').description('Make a sign-in link for one person').requiredOption('--role <role>', 'The role the person gets').option('--note <text>', 'Who it is for', '').option('--json', 'Print JSON')
    .action(async (opts: { role: string; note: string; json?: boolean }) => {
      const made = await api<{ id: string; token: string; expires: number }>('/people/invites', 'POST', { role: opts.role, note: opts.note });
      const url = `${interfaceUrl()}/join/${made.token}`;
      if (wantsJson(opts)) printJson({ id: made.id, url, expires: made.expires });
      else console.log(`${url}\nWorks once, until ${when(made.expires)}. It is shown only now.`);
    });
  users.command('set-role <id> <role>').description("Change a person's role").action(async (id: string, role: string) => { const p = await api<Person>(`/people/${encodeURIComponent(id)}`, 'PATCH', { role }); console.log(`${p.name}: ${p.role}`); });
  users.command('approve <id>').description('Let in a person who came by an invite and waits').action(async (id: string) => { const p = await api<Person>(`/people/${encodeURIComponent(id)}/approve`, 'POST'); console.log(`${p.name} is let in as ${p.role}.`); });
  users.command('remove <id>').description('Remove a person; their sessions end at once').action(async (id: string) => { await api(`/people/${encodeURIComponent(id)}`, 'DELETE'); console.log('Removed.'); });
}
