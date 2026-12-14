export interface KeyShape { what: string; pattern: RegExp }
export interface NamedSecret { what: string; pattern: RegExp; random: boolean }

export const KEY_SHAPES: KeyShape[] = [
  { what: 'a private key', pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----|[\s\S]*)/ },
  { what: 'an Anthropic key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { what: 'an API key', pattern: /\bsk-(?:proj-|or-v1-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/ },
  { what: 'a GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9]{30,}/ },
  { what: 'a GitHub token', pattern: /\bgithub_pat_[A-Za-z0-9_]{30,}/ },
  { what: 'a GitLab token', pattern: /\bgl(?:pat|dt|ptt|rt|cbt|oas|soat|ft|imt|agent)-[A-Za-z0-9_-]{20,}/ },
  { what: 'an AWS key id', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { what: 'a Google API key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { what: 'a Slack token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{20,}/ },
  { what: 'a Slack webhook', pattern: /https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9]+\/B[A-Za-z0-9]+\/[A-Za-z0-9]{20,}/ },
  { what: 'a Discord webhook', pattern: /https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{40,}/ },
  { what: 'a Stripe key', pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/ },
  { what: 'an npm token', pattern: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { what: 'a Hugging Face token', pattern: /\bhf_[A-Za-z0-9]{34,}\b/ },
  { what: 'a Telegram bot token', pattern: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/ },
  { what: 'a signed token (JWT)', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}/ },
];

export const NAMED_SECRETS: NamedSecret[] = [
  { what: 'an AWS secret key', pattern: /(?<before>aws_secret_access_key["']?\s*[:=]\s*["']?)(?<secret>[A-Za-z0-9/+=]{40})/i, random: false },
  { what: 'a bearer token', pattern: /(?<before>\b(?:Bearer|Basic)\s+)(?<secret>[A-Za-z0-9._~+/-]{20,}=*)/, random: false },
  { what: 'a password in an address', pattern: /(?<before>\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)(?<secret>[^\s@/]{3,})(?=@)/i, random: false },
  { what: 'a value named as a secret', pattern: /(?<before>\b[A-Za-z0-9_.-]*(?:api[_-]?key|access[_-]?key|private[_-]?key|secret|token|password|passwd|credential)[A-Za-z0-9_.-]*["']?\s*[:=]\s*["']?)(?<secret>[A-Za-z0-9_\-./+=~]{16,})/i, random: true },
];

export const HIDDEN_KEY = '[hidden key]';
