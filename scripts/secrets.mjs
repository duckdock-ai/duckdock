export const MAX_BYTES = 1024 * 1024;
export const SECRET_FILES = /(^|\/)(\.env(\..+)?|\.npmrc|\.netrc|\.pypirc|local\.key|signing\.key|.+\.key|credentials\.json|service-account.*\.json|settings\.local\.json|id_(rsa|ed25519|ecdsa|dsa)|.+\.(pem|p12|pfx|p8|keystore|jks|mobileprovision|provisionprofile))$/;
export const SECRET_TEXT = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/, 'an Anthropic key'],
  [/\bsk-(proj-|or-v1-)?[A-Za-z0-9_-]{32,}/, 'an API key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/, 'a GitHub token'],
  [/\bglpat-[A-Za-z0-9_-]{20,}/, 'a GitLab token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS key id'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
  [/\bxox[baprs]-[A-Za-z0-9-]{20,}/, 'a Slack token'],
  [/https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9]+\/B[A-Za-z0-9]+\/[A-Za-z0-9]{20,}/, 'a Slack webhook'],
  [/https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{40,}/, 'a Discord webhook'],
  [/\b(sk|rk)_live_[A-Za-z0-9]{20,}/, 'a Stripe key'],
  [/\bnpm_[A-Za-z0-9]{36}\b/, 'an npm token'],
  [/\bhf_[A-Za-z0-9]{34,}\b/, 'a Hugging Face token'],
  [/\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/, 'a Telegram bot token'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}/, 'a signed token (JWT)'],
];

export const isSecretFile = (file) => SECRET_FILES.test(file) && !file.endsWith('.example');
export const secretsIn = (text) => SECRET_TEXT.filter(([pattern]) => pattern.test(text)).map(([, what]) => what);
