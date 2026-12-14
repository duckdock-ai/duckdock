import { useEffect, useState } from 'react';
import { api } from './api';

const SHOW_LINE = 'duckdock-show-chat-line';
export interface ChatPlace { conversation: string; line: number | null }

export async function showChatLine(projectId: string, conversation: string, line: number | null): Promise<void> {
  await api(`/projects/${projectId}/conversations/${conversation}/open`, 'POST');
  window.dispatchEvent(new CustomEvent<ChatPlace>(SHOW_LINE, { detail: { conversation, line } }));
}

export function onChatLine(listener: (place: ChatPlace) => void): () => void {
  const heard = (e: Event) => listener((e as CustomEvent<ChatPlace>).detail);
  window.addEventListener(SHOW_LINE, heard);
  return () => window.removeEventListener(SHOW_LINE, heard);
}

export const chatLineId = (id: number) => `chat-line-${id}`;

export function useShownLine(conversation: string, lines: { id: number }[]): number | null {
  const [wanted, setWanted] = useState<ChatPlace | null>(null);
  useEffect(() => onChatLine(setWanted), []);
  const line = wanted?.line ?? null;
  const shown = wanted?.conversation === conversation && line !== null && lines.some((x) => x.id === line) ? line : null;
  useEffect(() => { if (shown !== null) document.getElementById(chatLineId(shown))?.scrollIntoView({ block: 'center' }); }, [shown]);
  return shown;
}
