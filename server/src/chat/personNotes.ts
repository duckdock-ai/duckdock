import { z } from 'zod';
import { personNotes } from '../db.js';
import { threatsIn } from '../knowledge/skillGuard.js';
import { announce } from '../platform/bus.js';
import { CommandError, define, personOf, type Actor, type PersonRef } from '../platform/command.js';
import { m } from '../platform/i18n.js';

const LOCAL_PERSON = 'operator';
const NOTE_CHARS = 240;
const NOTES_CHARS = 1500;

const keyOf = (person?: PersonRef) => person?.id ?? LOCAL_PERSON;
const plain = (note: string) => note.toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim();
const notesOf = (person?: PersonRef) => personNotes.of(keyOf(person)).map((row) => row.note);
function ownerOf(actor: Actor): PersonRef | undefined {
  if (actor.kind !== 'operator' && actor.kind !== 'lead') throw new CommandError('forbidden', m().personNotesOwn);
  return personOf(actor);
}

export function aboutPerson(person?: PersonRef): string {
  const notes = notesOf(person);
  return notes.length ? `${m().aboutPersonHeader}\n${notes.map((note) => `- ${note}`).join('\n')}` : '';
}

export const personNotesList = define({
  name: 'person.notes',
  effect: 'read',
  description: 'What the lead agent remembers about the person it talks to: short standing facts (how to address and answer them, their role, their lasting preferences). The lead agent is given them in every conversation with this person.',
  input: z.object({}),
  run: (_input, actor) => ({ notes: notesOf(ownerOf(actor)), limit: NOTES_CHARS }),
});

export const personNoteAdd = define({
  name: 'person.note_add',
  effect: 'write',
  description: `Remember one standing fact about the person the lead agent talks to, as one short sentence (up to ${NOTE_CHARS} characters). Only what the person said themselves and what will still matter in a later conversation; a fact about the project belongs to the project knowledge instead. A fact that is already remembered is refused.`,
  input: z.object({ note: z.string().trim().min(1).max(NOTE_CHARS) }),
  run: ({ note }, actor) => {
    const person = ownerOf(actor);
    const line = note.replace(/\s+/g, ' ');
    const known = notesOf(person);
    if (known.some((old) => plain(old) === plain(line))) throw new CommandError('invalid', m().personNoteKnown);
    const threats = threatsIn(line);
    if (threats.length) throw new CommandError('invalid', m().personNoteUnsafe(threats.map((threat) => m().skillThreats[threat]).join('; ')));
    if ([...known, line].join('\n').length > NOTES_CHARS) throw new CommandError('invalid', m().personNotesFull(NOTES_CHARS));
    personNotes.add(keyOf(person), line);
    announce({ type: 'state' });
    return { notes: notesOf(person) };
  },
});

export const personNoteRemove = define({
  name: 'person.note_remove',
  effect: 'write',
  description: 'Forget one fact about the person the lead agent talks to. `note` is the fact as remembered, or a part of it that only one fact holds.',
  input: z.object({ note: z.string().trim().min(1) }),
  run: ({ note }, actor) => {
    const person = ownerOf(actor);
    const known = notesOf(person);
    const meant = known.filter((old) => old === note);
    const found = meant.length ? meant : known.filter((old) => plain(old).includes(plain(note)));
    const [only, ...more] = found;
    if (!only || more.length) throw new CommandError('invalid', m().personNoteWhich(found.length));
    personNotes.drop(keyOf(person), only);
    announce({ type: 'state' });
    return { notes: notesOf(person) };
  },
});
