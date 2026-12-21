import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { conversationAttachments } from '../db.js';
import { keepFile } from '../fields/inputFiles.js';
import { projectFileRoute } from '../fields/taskFiles.js';
import { CommandError, type Actor } from '../platform/command.js';
import { chatImagesDir, fileType, isFileName, keepPicture } from '../platform/files.js';
import { m } from '../platform/i18n.js';

export const MAX_TASK_ATTACHMENTS = 8;
const STORED_SEP = '--';
const CHAT_ROUTE = '/api/chat-images/';
const TEXT_TYPE = 'text/plain';

const shownName = (stored: string) => (stored.includes(STORED_SEP) ? stored.slice(stored.indexOf(STORED_SEP) + STORED_SEP.length) : stored);

const PARAGRAPH = /\n{2,}/;
const BREAK = '\n\n';
const SPECIAL = /[.*+?^${}()|[\]\\]/g;
const literal = (text: string) => text.replace(SPECIAL, '\\$&');

interface Kept { ref: string; picture: boolean; markdown: string }
function kept(projectId: string, name: string): Kept {
  const bytes = readFileSync(join(chatImagesDir(), name));
  if (isFileName(name)) { const ref = keepPicture(fileType(name), bytes); return { ref, picture: true, markdown: `![](${ref})` }; }
  const file = keepFile(projectId, shownName(name), TEXT_TYPE, bytes);
  const ref = projectFileRoute(projectId, file.id);
  return { ref, picture: false, markdown: `[${file.name}](${ref})` };
}

const appended = (text: string, markdown: string) => [text.trimEnd(), markdown].filter(Boolean).join(BREAK);
const isPictureBlock = (block: string | undefined) => !!block && /^!\[[^\]]*\]\([^)]*\)$/.test(block.trim());

function pictureBlocks(blocks: string[], name: string, ref: string): string[] | null {
  const at = blocks.findIndex((block) => block.includes(name));
  if (at < 0) return null;
  const block = blocks[at] ?? '';
  const found = block.match(new RegExp(`!\\[([^\\]]*)\\]\\(${literal(name)}\\)`));
  const alt = found?.[1] ?? '';
  const picture = `![${alt}](${ref})`;
  if (found && block.trim() === found[0]) return blocks.with(at, picture);
  const said = found ? block.replace(found[0], alt ? `*${alt}*` : m().pictureBelow) : block.split(name).join(m().pictureBelow);
  let after = at + 1;
  while (isPictureBlock(blocks[after])) after += 1;
  return [...blocks.slice(0, at), said, ...blocks.slice(at + 1, after), picture, ...blocks.slice(after)];
}

function placed(description: string, name: string, one: Kept): string {
  const text = description.split(`${CHAT_ROUTE}${name}`).join(name);
  if (one.picture) return pictureBlocks(text.split(PARAGRAPH), name, one.ref)?.join(BREAK) ?? appended(text, one.markdown);
  if (text.includes(`(${name})`)) return text.split(`(${name})`).join(`(${one.ref})`);
  if (text.includes(name)) return text.split(name).join(one.markdown);
  return appended(text, one.markdown);
}

function ownedNames(actor: Actor, names: string[]): string[] {
  const conversationId = actor.kind === 'lead' ? actor.conversationId : undefined;
  if (!conversationId) throw new CommandError('invalid', m().attachmentsOutsideChat);
  const own = new Set(conversationAttachments(conversationId));
  for (const name of names) {
    if (!own.has(name) || basename(name) !== name || !existsSync(join(chatImagesDir(), name))) throw new CommandError('invalid', m().attachmentNotInChat(name));
  }
  return [...new Set(names)];
}

export function withAttachments(projectId: string, description: string, names: string[], actor: Actor): string {
  if (!names.length) return description;
  return ownedNames(actor, names).reduce((text, name) => placed(text, name, kept(projectId, name)), description);
}
