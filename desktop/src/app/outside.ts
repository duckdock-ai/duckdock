import { shell } from 'electron';

const WEB_SCHEMES = new Set(['http:', 'https:']);

const webAddress = (target: string) => URL.canParse(target) && WEB_SCHEMES.has(new URL(target).protocol);

export async function openOutside(target: string): Promise<void> {
  if (webAddress(target)) await shell.openExternal(target);
}
