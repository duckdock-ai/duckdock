export const SCREENS = ['welcome', 'model', 'project', 'ask'] as const;
export type Screen = (typeof SCREENS)[number];

interface Found<W extends string> { account: { signedIn: boolean } | null; found: boolean; env_key: string; ways: W[] }
interface PlanItem { act: string; widens: string[]; shared: unknown[] }
interface Plan { items: PlanItem[]; refused: unknown }

export const screenOf = (chosen: Screen | null, modelDone: boolean): Screen => chosen ?? (modelDone ? 'project' : 'welcome');
export const reachedOf = (screen: Screen, modelDone: boolean, projectDone: boolean): Screen[] => SCREENS.filter((one, n) => n <= SCREENS.indexOf(screen) || (one === 'model' && modelDone) || (one === 'project' && projectDone));

export function quickWayOf<W extends string>(offered: Found<W>): W | null {
  const way = (name: string) => offered.ways.find((one) => one === name);
  if (offered.account?.signedIn && way('local')) return way('local') ?? null;
  if (offered.env_key && way('api_key')) return way('api_key') ?? null;
  return offered.found ? way('endpoint') ?? null : null;
}

export const onePerVendor = <P extends { id: string; icon?: string }>(found: P[]): P[] => found.filter((one, n) => !found.slice(0, n).some((before) => (before.icon ?? before.id) === (one.icon ?? one.id)));

export const asksConsent = (plan: Plan): boolean => plan.refused !== null || plan.items.some((item) => item.act === 'remove' || item.widens.length > 0 || item.shared.length > 0);
