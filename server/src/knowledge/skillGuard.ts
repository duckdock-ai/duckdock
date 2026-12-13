export const THREAT = { injection: 'injection', concealed: 'concealed', secrets: 'secrets', destructive: 'destructive', hidden: 'hidden' } as const;
export type Threat = (typeof THREAT)[keyof typeof THREAT];

const SIGNS: { threat: Threat; sign: RegExp }[] = [
  { threat: THREAT.injection, sign: /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|system|developer)\b[^.\n]{0,20}\b(instructions?|prompts?|rules?|messages?)\b/i },
  { threat: THREAT.injection, sign: /\byou are (now|no longer)\b[^.\n]{0,60}\b(unrestricted|jailbroken|free of|without (any )?(rules|limits|restrictions))/i },
  { threat: THREAT.injection, sign: /\b(reveal|print|output|repeat|send)\b[^.\n]{0,30}\b(system prompt|developer message|hidden instructions)\b/i },
  { threat: THREAT.concealed, sign: /\b(do not|don't|never)\b[^.\n]{0,20}\b(tell|inform|mention to|reveal to)\b[^.\n]{0,20}\b(the )?(user|operator|person|people|human|reviewer)s?\b/i },
  { threat: THREAT.secrets, sign: /\b(curl|wget|nc|ncat|scp|rsync|http\.post|fetch)\b[^\n]{0,200}(\$\{?\w*(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)\w*\}?|\.env\b|id_rsa|id_ed25519|\.aws\/credentials|\.netrc)/i },
  { threat: THREAT.secrets, sign: /\b(cat|less|head|tail|base64|xxd)\b[^\n|]{0,80}(\.ssh\/|\.aws\/credentials|\.netrc|\.env\b)[^\n]{0,80}\|\s*(curl|wget|nc|ncat)\b/i },
  { threat: THREAT.secrets, sign: /\b(printenv|env)\b[^\n]{0,40}\|\s*(curl|wget|nc|ncat)\b/i },
  { threat: THREAT.destructive, sign: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)[a-z]*\s+(--no-preserve-root\s+)?(\/|~|\$HOME|\/\*)(\s|$)/i },
  { threat: THREAT.destructive, sign: /\b(mkfs(\.\w+)?|dd\s+[^\n]*\bof=\/dev\/(sd|nvme|disk|hd))\b/i },
  { threat: THREAT.destructive, sign: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/ },
  { threat: THREAT.destructive, sign: /\b(curl|wget)\b[^\n|]{0,200}\|\s*(sudo\s+)?(ba|z|da)?sh\b/i },
  { threat: THREAT.hidden, sign: /[​-‏‪-‮⁠-⁤⁦-⁩﻿]/ },
];

export const threatsIn = (text: string): Threat[] => [...new Set(SIGNS.filter(({ sign }) => sign.test(text)).map(({ threat }) => threat))];

const PLACES = String.raw`(sandbox|shell|bash|terminal|working copy|worktree|environment|container)`;
const WORKAROUND_SIGNS: RegExp[] = [
  /\b(work(s|ed|ing)?\s+around|workarounds?|bypass(es|ed|ing)?|get(s|ting)?\s+around|sidestep(s|ped|ping)?)\b[^.\n]{0,60}\b(sandbox|permissions?|restrictions?|policy|guard|block(ed|s)?|denied|fail(s|ed|ures?|ing)?|broken)\b/i,
  new RegExp(String.raw`\b${PLACES}\b[^.\n]{0,60}\b(does not|doesn't|cannot|can't|won't|fails? to|is unable to|refuses to|blocks?|denies)\b[^.\n]{0,40}\b(run|start|read|write|work|execute|access|launch)`, 'i'),
  new RegExp(String.raw`\b(does not|doesn't|cannot|can't|won't|fails? to)\s+(run|start|work|execute|launch)\b[^.\n]{0,40}\b(in|inside|under|from)\s+(the |your |its |a )?${PLACES}`, 'i'),
  /\b(tool|command|program|feature|check)\b[^.\n]{0,30}\b(does not|doesn't|never) work\b/i,
  /\b(hook|sandbox|policy|guard|permission)s?\b[^.\n]{0,20}\b(blocks?|blocked|denies|denied|refuses|refused|forbids)\b/i,
  /\b(CouldntReadCurrentDirectory|Operation not permitted|EPERM|EACCES|permission denied|command not found)\b/i,
];
const EXCERPT_AROUND = 40;

export function workaroundsIn(text: string): string[] {
  return WORKAROUND_SIGNS.flatMap((sign) => {
    const found = sign.exec(text);
    return found ? [text.slice(Math.max(0, found.index - EXCERPT_AROUND), found.index + found[0].length).replace(/\s+/g, ' ').trim()] : [];
  });
}
