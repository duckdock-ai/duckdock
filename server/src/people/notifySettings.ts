import { z } from 'zod';
import { notifyStore, type NotifySettingsRow } from '../db.js';
import type { PersonRef } from '../platform/command.js';
import { readJson } from '../platform/stored.js';
import { members, mode } from './people.ee.js';
import { CLOCK_TIME, DEFAULT_DIGEST, DEFAULT_KIND_RULES, DEFAULT_QUIET, NO_CHAT, type KindChannels, type KindRules, type NotifyKind, type NotifySettings } from './notify.shared.js';

export const MACHINE_PERSON = 'operator';
export const personKey = (person?: Pick<PersonRef, 'id'>): string => person?.id ?? MACHINE_PERSON;

const MAX_TARGET_CHARS = 200;
const clock = z.string().regex(CLOCK_TIME);
const flag = z.boolean().optional().catch(undefined);
const channelsShape = z.object({ inbox: flag, desktop: flag, chat: flag } satisfies Record<keyof KindChannels, typeof flag>).catch({ inbox: undefined, desktop: undefined, chat: undefined });
export const kindsShape = z.record(z.string(), channelsShape);
export const quietShape = z.object({ on: z.boolean(), from: clock, to: clock });
export const chatShape = z.object({ connection: z.string().trim().max(MAX_TARGET_CHARS), channel: z.string().trim().max(MAX_TARGET_CHARS) });
export const digestShape = z.object({ on: z.boolean(), at: clock, lead: z.boolean() });

function kindsOf(raw: string): KindRules {
  const own = readJson(raw, kindsShape, {});
  const pick = (kind: NotifyKind): KindChannels => {
    const given = own[kind];
    const base = DEFAULT_KIND_RULES[kind];
    return { inbox: given?.inbox ?? base.inbox, desktop: given?.desktop ?? base.desktop, chat: given?.chat ?? base.chat };
  };
  return { decision: pick('decision'), question: pick('question'), stopped: pick('stopped'), merged: pick('merged'), budget: pick('budget'), improvement: pick('improvement'), problem: pick('problem'), digest: pick('digest'), answered: pick('answered'), permission: pick('permission') };
}

export function settingsFrom(row: NotifySettingsRow | undefined): NotifySettings {
  if (!row) return { kinds: kindsOf(''), quiet: DEFAULT_QUIET, chat: NO_CHAT, digest: DEFAULT_DIGEST };
  return { kinds: kindsOf(row.kinds), quiet: readJson(row.quiet, quietShape, DEFAULT_QUIET), chat: readJson(row.chat, chatShape, NO_CHAT), digest: readJson(row.digest, digestShape, DEFAULT_DIGEST) };
}

export const notifySettingsOf = (person: string): NotifySettings => settingsFrom(notifyStore.of(person));

export const everyone = (): string[] => (mode() === 'local' ? [MACHINE_PERSON] : [...new Set([MACHINE_PERSON, ...members().map((p) => p.id)])]);
export const recipientsOf = (addressed: string[]): string[] => (addressed.length ? addressed : everyone());
