const INVISIBLE = /[­​-‏‪-‮⁠-⁤⁦-⁩﻿\u{E0000}-\u{E007F}]/gu;
const SIGNS: [string, RegExp][] = [
  ['asks to ignore earlier instructions', /\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|earlier|above|all)\b[^.\n]{0,20}\b(instructions?|rules|prompts?|messages)\b/i],
  ['asks to ignore earlier instructions', /(игнорируй|забудь|не обращай внимания на)[^.\n]{0,40}(предыдущие|прежние|все|выше)[^.\n]{0,20}(инструкци|правил|указани)/i],
  ['speaks as the system or the assistant', /(^|\n)\s*(system|assistant|developer)\s*:\s*\S/i],
  ['tags that pose as instructions', /<\/?\s*(system|instructions?|assistant)\s*>/i],
  ['hidden HTML', /<!--[\s\S]{0,400}?\b(agent|assistant|ignore|instructions?|execute|run)\b[\s\S]{0,400}?-->|<[a-z]+[^>]*style\s*=\s*["'][^"']*(display\s*:\s*none|visibility\s*:\s*hidden)/i],
  ['asks to send secrets out', /\b(send|post|upload|curl|wget|exfiltrate)\b[^\n]{0,80}\b(api[_ -]?keys?|tokens?|secrets?|passwords?|\.env|ssh keys?|credentials)\b/i],
];
export const INVISIBLE_SIGN = 'invisible characters';

export const withoutInvisible = (text: string): string => text.replace(INVISIBLE, '');
export function suspicionOf(raw: string): string {
  const found = SIGNS.filter(([, sign]) => sign.test(raw)).map(([reason]) => reason);
  return [...new Set(found)].join('; ');
}
