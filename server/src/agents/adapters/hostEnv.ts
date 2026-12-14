const DUCKDOCK_DECIDES = ['CLAUDE_CODE_EFFORT_LEVEL'];
const SECRET_NAME = /KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|^AWS_/i;

export function hostEnv(): Record<string, string> {
  return Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !DUCKDOCK_DECIDES.includes(entry[0])));
}

const withoutSecrets = (env: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(env).filter(([name]) => !SECRET_NAME.test(name)));

export const agentEnv = (passed: Record<string, string>): Record<string, string> => ({ ...withoutSecrets(hostEnv()), ...passed });
