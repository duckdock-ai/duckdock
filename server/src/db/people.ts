import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import './core.js';
import { orm } from './connection.js';
import { accessKeys, browserKeys, conversations, invites, people, peopleLog, personNotes as notes, runs, sessions, tasks, type BrowserKey, type Invite, type PeopleLogEntry, type Person, type PersonNote, type Session } from './schema/index.js';

export type { BrowserKey, Invite, PeopleLogEntry, Person, PersonNote, Session } from './schema/index.js';
export const peopleStore = {
  log: (e: Omit<PeopleLogEntry, 'id'>) => { orm.insert(peopleLog).values(e).run(); },
  logs: (limit: number): PeopleLogEntry[] => orm.select().from(peopleLog).orderBy(desc(peopleLog.id)).limit(limit).all(),
  people: (): Person[] => orm.select().from(people).orderBy(asc(people.created)).all(),
  person: (id: string): Person | undefined => orm.select().from(people).where(eq(people.id, id)).get(),
  savePerson(p: Person): Person {
    orm.insert(people).values(p).onConflictDoUpdate({ target: people.id, set: { pending: p.pending, name: p.name, role: p.role, disabled: p.disabled } }).run();
    return p;
  },
  claimUnsigned(id: string) {
    orm.transaction((tx) => {
      tx.update(tasks).set({ author: id }).where(eq(tasks.author, '')).run();
      tx.update(runs).set({ person_id: id }).where(eq(runs.person_id, '')).run();
      tx.update(conversations).set({ person_id: id }).where(eq(conversations.person_id, '')).run();
    });
  },
  seen: (id: string, at: number) => { orm.update(people).set({ last_seen: at }).where(eq(people.id, id)).run(); },
  keyOwner: (hash: string): string | undefined => orm.select({ person_id: accessKeys.person_id }).from(accessKeys).where(eq(accessKeys.hash, hash)).get()?.person_id,
  hasKey: (personId: string): boolean => !!orm.select({ hash: accessKeys.hash }).from(accessKeys).where(eq(accessKeys.person_id, personId)).get(),
  setKey: (personId: string, hash: string) => {
    const created = Date.now();
    orm.insert(accessKeys).values({ hash, person_id: personId, created }).onConflictDoUpdate({ target: accessKeys.person_id, set: { hash, created } }).run();
  },
  dropPerson(id: string) {
    orm.delete(people).where(eq(people.id, id)).run();
  },
  session: (hash: string): Session | undefined => orm.select().from(sessions).where(eq(sessions.hash, hash)).get(),
  addSession: (s: Session) => { orm.insert(sessions).values(s).run(); },
  dropSession: (hash: string) => { orm.delete(sessions).where(eq(sessions.hash, hash)).run(); },
  dropSessions: (personId: string) => { orm.delete(sessions).where(eq(sessions.person_id, personId)).run(); },
  browserKey: (hash: string): BrowserKey | undefined => orm.select().from(browserKeys).where(eq(browserKeys.hash, hash)).get(),
  browserKeys: (): BrowserKey[] => orm.select().from(browserKeys).orderBy(desc(browserKeys.last_used)).all(),
  addBrowserKey: (key: BrowserKey) => { orm.insert(browserKeys).values(key).run(); },
  browserUsed: (hash: string, at: number) => { orm.update(browserKeys).set({ last_used: at }).where(eq(browserKeys.hash, hash)).run(); },
  dropBrowserKey: (hash: string) => { orm.delete(browserKeys).where(eq(browserKeys.hash, hash)).run(); },
  dropBrowserKeyById: (id: string): boolean => orm.delete(browserKeys).where(eq(browserKeys.id, id)).run().changes > 0,
  dropBrowserKeys: () => { orm.delete(browserKeys).run(); },
  invites: (): Invite[] => orm.select().from(invites).orderBy(desc(invites.created)).all(),
  addInvite(i: Pick<Invite, 'id' | 'hash' | 'role' | 'note' | 'by' | 'created' | 'expires' | 'trusted'>) { orm.insert(invites).values(i).run(); return i; },
  useInvite: (id: string, personId: string) => { orm.update(invites).set({ used: Date.now(), person_id: personId }).where(eq(invites.id, id)).run(); },
  dropInvite: (id: string) => { orm.delete(invites).where(and(eq(invites.id, id), isNull(invites.used))).run(); },
};
export const personNotes = {
  of: (person: string): PersonNote[] => orm.select().from(notes).where(eq(notes.person, person)).orderBy(asc(notes.created), asc(sql`rowid`)).all(),
  add: (person: string, note: string) => { orm.insert(notes).values({ person, note, created: Date.now() }).run(); },
  drop: (person: string, note: string) => { orm.delete(notes).where(and(eq(notes.person, person), eq(notes.note, note))).run(); },
};
