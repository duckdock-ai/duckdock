const LINKS = 'links';
interface Found { kind: string; items: string[] }
export interface CheckClaim { command: string; passed: boolean; ran: boolean }

export function checkClaims(checks: readonly { command: string; passed: boolean }[], evidence: readonly Found[]): CheckClaim[] {
  const unrun = evidence.find((one) => one.kind === LINKS)?.items ?? [];
  return checks.map((check) => ({ command: check.command, passed: check.passed, ran: !unrun.includes(check.command) }));
}
