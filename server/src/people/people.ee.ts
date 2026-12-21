import { FEATURES, QUOTAS, licensed, quotaOf, withinQuota } from '../settings/license.js';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { CommandError, define, mayManage, onForbid, type Actor, type Effect, type PersonRef } from '../platform/command.js';
import { forgetSetting, getSetting, newId, peopleStore as store, setSetting, type Invite, type PeopleLogEntry, type Person } from '../db.js';
import { DUCKDOCK_HOME, OWNER_ONLY } from '../platform/home.js';
import { credentialHash } from '../platform/instanceKey.js';
import { m } from '../platform/i18n.js';
import { DAY_MS, MINUTE_MS, SECOND_MS } from '../platform/units.js';
import { readJson } from '../platform/stored.js';
import { present } from '../platform/present.shared.js';

const MAX_ROLE_ID_CHARS = 24;
const MAX_ROLE_NAME_CHARS = 40;
const MAX_ROLES = 12;
const MAX_PERSON_NAME_CHARS = 60;
const MAX_INVITE_NOTE_CHARS = 80;

onForbid(() => m().roleForbids, (name) => m().draftOnly(name), (name, use) => m().ruleMayNot(name, use));

export const EFFECTS: Effect[] = ['read', 'write', 'destructive'];
export interface Role { id: string; name: string; effects: Effect[]; manage: boolean }
const DEFAULT_ROLES: Role[] = [
  { id: 'owner', name: '', effects: EFFECTS, manage: true },
  { id: 'member', name: '', effects: ['read', 'write'], manage: false },
  { id: 'viewer', name: '', effects: ['read'], manage: false },
];
const roleShape = z.object({ id: z.string().trim().min(1).max(MAX_ROLE_ID_CHARS), name: z.string().trim().max(MAX_ROLE_NAME_CHARS).default(''), effects: z.array(z.enum(['read', 'write', 'destructive'])), manage: z.boolean() });
const ROLES_KEY = 'roles';
const MODE_KEY = 'access';
export const MODES = ['local', 'shared'] as const;
export type Mode = (typeof MODES)[number];

const INVITE_DAYS = 7;
const SESSION_DAYS = 30;
const SEEN_EVERY_MS = 60_000;
const TOKEN_BYTES = 24;
const LOG_SHOWN = 100;
type LogAction = 'opened' | 'closed' | 'invited' | 'invite_revoked' | 'joined' | 'approved' | 'refused' | 'removed' | 'role' | 'shut_out' | 'let_back' | 'renamed' | 'roles' | 'signed_out_everywhere' | 'own_key';
const by = (actor: Actor) => (actor.kind === 'operator' ? actor.person?.name ?? '' : '');
const record = (action: LogAction, who: string, subject = '', detail = '') => store.log({ ts: Date.now(), by: who, action, subject, detail });

export function roles(): Role[] {
  const saved = readJson(getSetting(ROLES_KEY), z.array(roleShape), []);
  return saved.length ? saved : DEFAULT_ROLES;
}
const roleOf = (id: string) => roles().find((r) => r.id === id);
export const mode = (): Mode => (getSetting(MODE_KEY) === 'shared' ? 'shared' : 'local');

const hash = credentialHash;
const token = () => randomBytes(TOKEN_BYTES).toString('base64url');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const KEY_FILE = join(DUCKDOCK_HOME, 'local.key');
const RENEW_KEY = 'local_key_renew';
const writeLocalKey = () => { writeFileSync(KEY_FILE, token(), { mode: OWNER_ONLY }); chmodSync(KEY_FILE, OWNER_ONLY); };
export function localKey(): string {
  if (!existsSync(KEY_FILE)) writeLocalKey();
  return readFileSync(KEY_FILE, 'utf8').trim();
}
export function prepareLocalKey(): void {
  if (getSetting(RENEW_KEY)) { writeLocalKey(); forgetSetting(RENEW_KEY); }
  localKey();
}

const ref = (person: Person): PersonRef | null => {
  const role = roleOf(person.role);
  return role && !person.disabled && !person.pending ? { id: person.id, name: person.name, effects: role.effects, manage: role.manage } : null;
};

const holdsKey = (given: string | undefined) => !!given && same(given, localKey());
function holdsBrowserKey(given: string | undefined): boolean {
  const hashed = given ? hash(given) : '';
  const key = hashed ? store.browserKey(hashed) : undefined;
  const now = Date.now();
  if (!key || key.expires < now) return false;
  if (now - key.last_used > SEEN_EVERY_MS) store.browserUsed(hashed, now);
  return true;
}

export function identify(given: { localKey?: string; browserKey?: string; session?: string }): Actor | null {
  if (holdsKey(given.localKey)) return { kind: 'operator' };
  if (mode() === 'local') return holdsBrowserKey(given.browserKey) ? { kind: 'operator' } : null;
  const session = given.session ? store.session(hash(given.session)) : undefined;
  if (!session || session.expires < Date.now()) return null;
  const person = store.person(session.person_id);
  const who = admitted(person);
  if (!person || !who) return null;
  if (Date.now() - person.last_seen > SEEN_EVERY_MS) store.seen(person.id, Date.now());
  return { kind: 'operator', person: who };
}

const admitted = (person: Person | undefined): PersonRef | undefined => {
  const who = person && ref(person);
  return person && who && (teamsOpen() || owner()?.id === person.id) ? who : undefined;
};

export const admittedPerson = (id: string): PersonRef | undefined => admitted(store.person(id));
export const roleIdOf = (personId: string): string | null => store.person(personId)?.role ?? null;
const NO_RIGHTS: Omit<PersonRef, 'id'> = { name: '', effects: [], manage: false };
export const actingFor = (id: string): PersonRef => { const person = store.person(id); return (person && ref(person)) || { id, ...NO_RIGHTS }; };
export const ownerRights = (id: string): PersonRef | undefined => (mode() === 'local' ? undefined : actingFor(id));
export function personByKey(key: string): PersonRef | undefined {
  const id = key ? store.keyOwner(hash(key)) : undefined;
  return id ? admitted(store.person(id)) : undefined;
}

export function waits(session: string | undefined): boolean {
  const found = session && mode() === 'shared' ? store.session(hash(session)) : undefined;
  return !!found && found.expires > Date.now() && store.person(found.person_id)?.pending === 1;
}

export const ACTIVITY = ['active', 'idle'] as const;
export type Activity = (typeof ACTIVITY)[number];
export type PresenceState = Activity | 'offline';
const activity = new Map<string, Activity>();
export function setActivity(personId: string, state: Activity) {
  if (activity.get(personId) === state) return;
  activity.set(personId, state);
  announce({ type: 'people' });
}
export interface Whereabouts { project_id: string; view: string; task: string | null }
const whereabouts = new Map<string, Whereabouts>();
export function setWhereabouts(personId: string, where: Whereabouts) {
  const before = whereabouts.get(personId);
  if (before && before.project_id === where.project_id && before.view === where.view && before.task === where.task) return;
  whereabouts.set(personId, where);
  announce({ type: 'people' });
}
const presence = (personId: string): PresenceState => (here.has(personId) ? activity.get(personId) ?? 'active' : 'offline');

const here = new Map<string, number>();
export const openByPerson = (taskId: string): boolean => [...whereabouts.entries()].some(([personId, where]) => where.task === taskId && here.has(personId));
const streams = new Map<string, Set<() => void>>();
export function arrive(personId: string, close: () => void): () => void {
  here.set(personId, (here.get(personId) ?? 0) + 1);
  streams.set(personId, (streams.get(personId) ?? new Set()).add(close));
  announce({ type: 'people' });
  return () => {
    streams.get(personId)?.delete(close);
    const left = (here.get(personId) ?? 1) - 1;
    if (left > 0) here.set(personId, left); else { here.delete(personId); activity.delete(personId); whereabouts.delete(personId); }
    store.seen(personId, Date.now());
    announce({ type: 'people' });
  };
}

const cutListeners: ((personId: string) => void)[] = [];
export function onCutOff(fn: (personId: string) => void) { cutListeners.push(fn); }
function cutOff(personId: string) {
  disconnect(personId);
  for (const fn of cutListeners) fn(personId);
}
function disconnect(personId: string) { for (const close of [...(streams.get(personId) ?? [])]) close(); }
function narrows(from: string, to: string): boolean {
  const [a, b] = [roleOf(from), roleOf(to)];
  return !a || !b || (a.manage && !b.manage) || a.effects.some((e) => !b.effects.includes(e));
}

export const members = (): PersonRef[] => store.people().flatMap((p) => ref(p) ?? []);
const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
function holds(actor: Actor, role: Role | undefined): boolean {
  if (actor.kind !== 'operator') return false;
  if (!actor.person) return true;
  const own = roleOf(store.person(actor.person.id)?.role ?? '');
  return !!own && !!role && role.effects.every((e) => own.effects.includes(e));
}
const within = (actor: Actor, role: string) => { if (!holds(actor, roleOf(role))) throw new CommandError('forbidden', m().beyondOwn); };
const changed = () => announce({ type: 'people' });
const openInvites = () => store.invites().filter((i) => !i.used && i.expires > Date.now());
const managers = () => store.people().filter((p) => ref(p)?.manage);
const seated = () => store.people().filter((p) => ref(p));
const owner = () => managers().sort((a, b) => a.created - b.created)[0];
export function machineOwner(): Person {
  const known = owner();
  if (known) return known;
  const role = roles().find((r) => r.manage) ?? present(DEFAULT_ROLES[0], 'default role');
  return store.savePerson({ id: newId(), name: m().operatorName, role: role.id, created: Date.now(), last_seen: 0, disabled: 0, pending: 0 });
}
export const signedBy = (person?: Pick<PersonRef, 'id'>): string => person?.id ?? machineOwner().id;
export function settleOwner(): void { store.claimUnsigned(machineOwner().id); }
const teamsOpen = () => licensed(FEATURES.teams) && withinQuota(QUOTAS.people, seated().length);
function seat() {
  if (!licensed(FEATURES.teams)) throw new CommandError('forbidden', m().teamsUnlicensed);
  if (!withinQuota(QUOTAS.people, seated().length + 1)) throw new CommandError('conflict', m().seatsTaken(quotaOf(QUOTAS.people)));
}

export interface PeopleView { mode: Mode; roles: Role[]; people: (Person & { here: boolean; presence: PresenceState; where: Whereabouts | null })[]; invites: Omit<Invite, 'hash'>[]; log: PeopleLogEntry[] }
export const peopleList = define({
  name: 'people.list', effect: 'read', description: 'People of this DuckDock, their roles, who is here now, and invites not yet used.',
  input: z.object({}),
  run: (_, actor): PeopleView => ({
    mode: mode(), roles: roles(),
    people: store.people().map((p) => ({ ...p, here: here.has(p.id), presence: presence(p.id), where: whereabouts.get(p.id) ?? null })),
    invites: mayManage(actor) ? openInvites().map(({ hash: _hash, ...rest }) => rest) : [],
    log: mayManage(actor) ? store.logs(LOG_SHOWN) : [],
  }),
});

function makeInvite(role: string, note: string, by: string, trusted = false) {
  if (!roleOf(role)) throw new CommandError('invalid', m().unknownRole(role));
  const secret = token();
  const invite = store.addInvite({ id: newId(), hash: hash(secret), role, note, by, created: Date.now(), expires: Date.now() + INVITE_DAYS * DAY_MS, trusted: trusted ? 1 : 0 });
  changed();
  return { id: invite.id, token: secret, expires: invite.expires };
}
export const peopleInvite = define({
  name: 'people.invite', lead: 'never', effect: 'write', description: 'Make an invite for one person with a role. The token is shown once; it works once and for seven days.',
  input: z.object({ role: z.string(), note: z.string().trim().max(MAX_INVITE_NOTE_CHARS).default('') }),
  run: (input, actor) => { manage(actor); within(actor, input.role); seat(); const made = makeInvite(input.role, input.note, actor.kind === 'operator' ? actor.person?.id ?? '' : ''); record('invited', by(actor), input.note, input.role); return made; },
});
export const peopleInviteRevoke = define({
  name: 'people.inviteRevoke', effect: 'destructive', description: 'Cancel an invite that has not been used.',
  input: z.object({ id: z.string() }),
  run: (input, actor): { ok: true } => { manage(actor); const invite = openInvites().find((i) => i.id === input.id); store.dropInvite(input.id); if (invite) record('invite_revoked', by(actor), invite.note, invite.role); changed(); return { ok: true }; },
});

function keepManager(after: Person[]) {
  if (mode() === 'shared' && !after.some((p) => ref(p)?.manage)) throw new CommandError('conflict', m().lastManager);
}
function managed(id: string, actor: Actor): Person {
  manage(actor);
  const person = store.person(id);
  if (!person) throw new CommandError('not_found', m().personMissing);
  return person;
}
export const peopleUpdate = define({
  name: 'people.update', lead: 'ask', effect: 'write', description: "Change a person's name or role, or shut them out without removing them (disabled).",
  input: z.object({ id: z.string(), name: z.string().trim().min(1).max(MAX_PERSON_NAME_CHARS).optional(), role: z.string().optional(), disabled: z.boolean().optional() }),
  run: (input, actor): Person => {
    const person = managed(input.id, actor);
    if (input.role !== undefined && !roleOf(input.role)) throw new CommandError('invalid', m().unknownRole(input.role));
    within(actor, person.role);
    if (input.role !== undefined) within(actor, input.role);
    const next = { ...person, ...(input.name ? { name: input.name } : {}), ...(input.role ? { role: input.role } : {}), ...(input.disabled !== undefined ? { disabled: input.disabled ? 1 : 0 } : {}) };
    keepManager(store.people().map((p) => (p.id === next.id ? next : p)));
    store.savePerson(next);
    if (next.disabled) store.dropSessions(person.id);
    if (next.disabled || narrows(person.role, next.role)) cutOff(person.id);
    if (next.role !== person.role) record('role', by(actor), next.name, `${person.role} → ${next.role}`);
    if (next.disabled !== person.disabled) record(next.disabled ? 'shut_out' : 'let_back', by(actor), next.name);
    if (next.name !== person.name) record('renamed', by(actor), next.name, person.name);
    changed();
    return next;
  },
});
export const peopleRemove = define({
  name: 'people.remove', effect: 'destructive', description: 'Remove a person from this DuckDock; their sessions end at once.',
  input: z.object({ id: z.string() }),
  run: (input, actor): { ok: true } => {
    const person = managed(input.id, actor);
    within(actor, person.role);
    keepManager(store.people().filter((p) => p.id !== person.id));
    store.dropPerson(person.id);
    cutOff(person.id);
    record(person.pending ? 'refused' : 'removed', by(actor), person.name, person.role);
    changed();
    return { ok: true };
  },
});
export const peopleApprove = define({
  name: 'people.approve', lead: 'ask', effect: 'write', description: 'Let in a person who came by an invite and waits. To refuse them, remove them.',
  input: z.object({ id: z.string() }),
  run: (input, actor): Person => {
    const person = managed(input.id, actor);
    within(actor, person.role);
    const next = store.savePerson({ ...person, pending: 0 });
    record('approved', by(actor), person.name, person.role);
    changed();
    return next;
  },
});
export const peopleRoles = define({
  name: 'people.roles', lead: 'ask', effect: 'write', description: 'Replace the list of roles: what each allows (read, write, destructive) and whether it may manage DuckDock. The first role always may do everything.',
  input: z.object({ roles: z.array(roleShape).min(1).max(MAX_ROLES), move: z.record(z.string(), z.string()).default({}) }),
  run: (input, actor): Role[] => {
    manage(actor);
    const [first] = input.roles;
    if (!first || !first.manage || EFFECTS.some((e) => !first.effects.includes(e))) throw new CommandError('invalid', m().ownerRoleFixed);
    const ids = new Set(input.roles.map((r) => r.id));
    if (ids.size !== input.roles.length) throw new CommandError('invalid', m().unknownRole(''));
    const moved = store.people().filter((p) => !ids.has(p.role)).map((p) => ({ person: p, to: input.move[p.role] }));
    const lost = moved.find((x) => !x.to || !ids.has(x.to));
    if (lost) throw new CommandError('conflict', m().roleHasPeople(lost.person.role));
    const after = (role: string) => input.roles.find((r) => r.id === role);
    if (mode() === 'shared' && !store.people().some((p) => !p.disabled && !p.pending && after(input.move[p.role] ?? p.role)?.manage)) throw new CommandError('conflict', m().lastManager);
    const before = roles();
    const same = (x: Role, y: Role | undefined) => !!y && x.manage === y.manage && x.effects.length === y.effects.length && x.effects.every((e) => y.effects.includes(e));
    const touched = [...input.roles.filter((r) => !same(r, before.find((b) => b.id === r.id))), ...before.filter((b) => !same(b, after(b.id)))];
    if (touched.some((r) => !holds(actor, r))) throw new CommandError('forbidden', m().beyondOwn);
    setSetting(ROLES_KEY, JSON.stringify(input.roles));
    for (const { person, to } of moved) if (to) { store.savePerson({ ...person, role: to }); record('role', by(actor), person.name, `${person.role} → ${to}`); cutOff(person.id); }
    record('roles', by(actor), '', input.roles.map((r) => r.id).join(', '));
    const lessened = new Set(before.filter((r) => { const now = input.roles.find((x) => x.id === r.id); return !now || (r.manage && !now.manage) || r.effects.some((e) => !now.effects.includes(e)); }).map((r) => r.id));
    for (const p of store.people()) if (lessened.has(p.role)) cutOff(p.id);
    changed();
    return input.roles;
  },
});

function signIn(personId: string): string {
  const secret = token();
  store.addSession({ hash: hash(secret), person_id: personId, created: Date.now(), expires: Date.now() + SESSION_DAYS * DAY_MS });
  return secret;
}
export const SESSION_SECONDS = (SESSION_DAYS * DAY_MS) / SECOND_MS;

export const peopleMode = define({
  name: 'people.mode', lead: 'ask', effect: 'write', description: 'shared: people come in by invites and everyone signs in. local: one operator on this machine, no sign-in.',
  input: z.object({ mode: z.enum(MODES), name: z.string().trim().max(MAX_PERSON_NAME_CHARS).default('') }),
  run: (input, actor): { mode: Mode; session: string | null } => {
    manage(actor);
    if (input.mode === mode()) return { mode: input.mode, session: null };
    if (input.mode === 'shared' && !licensed(FEATURES.teams)) throw new CommandError('forbidden', m().teamsUnlicensed);
    let session: string | null = null;
    if (input.mode === 'shared' && !managers().length) {
      if (!input.name) throw new CommandError('invalid', m().nameRequired);
      const [first] = roles();
      if (!first) throw new CommandError('invalid', m().ownerRoleFixed);
      const person = store.savePerson({ id: newId(), name: input.name, role: first.id, created: Date.now(), last_seen: Date.now(), disabled: 0, pending: 0 });
      session = signIn(person.id);
    }
    setSetting(MODE_KEY, input.mode);
    record(input.mode === 'shared' ? 'opened' : 'closed', by(actor));
    announce({ type: 'state' });
    changed();
    return { mode: input.mode, session };
  },
});

export function joinByInvite(raw: unknown): { person: Person; session: string } {
  const given = z.object({ token: z.string().min(1), name: z.string().trim().min(1, m().nameRequired).max(MAX_PERSON_NAME_CHARS) }).safeParse(raw);
  if (!given.success) throw new CommandError('invalid', m().nameRequired);
  const invite = openInvites().find((i) => same(i.hash, hash(given.data.token)));
  if (!invite || !roleOf(invite.role)) throw new CommandError('not_found', m().inviteMissing);
  if (!invite.trusted) seat();
  const unclaimed = invite.trusted ? store.people().find((p) => p.id === owner()?.id && p.last_seen === 0) : undefined;
  const person = store.savePerson(unclaimed
    ? { ...unclaimed, name: given.data.name, last_seen: Date.now() }
    : { id: newId(), name: given.data.name, role: invite.role, created: Date.now(), last_seen: Date.now(), disabled: 0, pending: invite.trusted ? 0 : 1 });
  store.useInvite(invite.id, person.id);
  record('joined', person.name, person.name, invite.role);
  changed();
  return { person, session: signIn(person.id) };
}
export function signOut(session: string | undefined) { if (session) store.dropSession(hash(session)); }

function self(actor: Actor): Person {
  const person = actor.kind === 'operator' && actor.person ? store.person(actor.person.id) : undefined;
  if (!person) throw new CommandError('forbidden', m().needSignIn);
  return person;
}
export const peopleAccessKey = define({
  name: 'people.accessKey', lead: 'never', effect: 'read', description: 'Issue the key the person connects an agent of their own with. It is shown once; the earlier key of the same person stops working. The agent acts with the rights of that person.',
  input: z.object({}),
  run: (_, actor): { key: string } => {
    const person = self(actor);
    const key = token();
    store.setKey(person.id, hash(key));
    record('own_key', person.name, person.name);
    return { key };
  },
});
export const hasAccessKey = (actor: Actor) => actor.kind === 'operator' && !!actor.person && store.hasKey(actor.person.id);

export const peopleRename = define({
  name: 'people.rename', lead: 'ask', effect: 'read', description: 'Change your own name in this DuckDock.',
  input: z.object({ name: z.string().trim().min(1).max(MAX_PERSON_NAME_CHARS) }),
  run: (input, actor): Person => {
    const person = self(actor);
    const next = store.savePerson({ ...person, name: input.name });
    if (next.name !== person.name) record('renamed', person.name, next.name, person.name);
    changed();
    return next;
  },
});
export const peopleSignOutEverywhere = define({
  name: 'people.signOutEverywhere', lead: 'ask', effect: 'read', description: 'End all your sessions on every device; the one you call from stays signed in.',
  input: z.object({}),
  run: (_, actor): { session: string } => {
    const person = self(actor);
    store.dropSessions(person.id);
    disconnect(person.id);
    record('signed_out_everywhere', person.name, person.name);
    return { session: signIn(person.id) };
  },
});

export function ownerInvite(): string | null {
  const [first] = roles();
  return mode() === 'shared' && first ? makeInvite(first.id, '', '', true).token : null;
}

const OPEN_LINK_MINUTES = 15;
const OPEN_LINK_MS = OPEN_LINK_MINUTES * MINUTE_MS;
const openLinks = new Map<string, number>();
export function openLink(): string {
  const now = Date.now();
  for (const [code, expires] of openLinks) if (expires < now) openLinks.delete(code);
  const code = token();
  openLinks.set(hash(code), now + OPEN_LINK_MS);
  return code;
}

function newBrowserKey(): string {
  const secret = token();
  const now = Date.now();
  store.addBrowserKey({ hash: hash(secret), id: newId(), created: now, last_used: now, expires: now + SESSION_DAYS * DAY_MS });
  return secret;
}

export function browserKeyFor(given: { code?: string | undefined; key?: string | undefined }): string | null {
  if (mode() !== 'local') return null;
  if (holdsKey(given.key)) return newBrowserKey();
  const hashed = given.code ? hash(given.code) : '';
  const expires = openLinks.get(hashed);
  openLinks.delete(hashed);
  return expires !== undefined && expires >= Date.now() ? newBrowserKey() : null;
}

export function forgetBrowser(browserKey: string | undefined) { if (browserKey) store.dropBrowserKey(hash(browserKey)); }
export const browserIdOf = (browserKey: string | undefined): string => (browserKey ? store.browserKey(hash(browserKey))?.id ?? '' : '');

export const peopleBrowsers = define({
  name: 'people.browsers', lead: 'never', effect: 'read', description: 'The browsers signed in to DuckDock on this machine: when each was signed in and last used. The credentials themselves are never shown.',
  input: z.object({}),
  run: (_, actor): { id: string; created: number; last_used: number }[] => {
    manage(actor);
    const now = Date.now();
    return store.browserKeys().filter((key) => key.expires >= now).map(({ id, created, last_used }) => ({ id, created, last_used }));
  },
});

export const peopleForgetBrowser = define({
  name: 'people.forgetBrowser', lead: 'ask', effect: 'destructive', description: 'End the sign-in of one browser on this machine; it opens DuckDock again from the sign-in screen.',
  input: z.object({ id: z.string().min(1) }),
  run: ({ id }, actor): { ok: true } => {
    manage(actor);
    if (!store.dropBrowserKeyById(id)) throw new CommandError('not_found', m().browserGone);
    return { ok: true };
  },
});

export const peopleForgetBrowsers = define({
  name: 'people.forgetBrowsers', lead: 'ask', effect: 'destructive', description: 'End the sign-in of every browser on this machine; each opens DuckDock again with duckdock dashboard or the key of this machine.',
  input: z.object({}),
  run: (_, actor): { ok: true } => {
    manage(actor);
    store.dropBrowserKeys();
    return { ok: true };
  },
});
