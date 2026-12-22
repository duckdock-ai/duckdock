export interface HostingTiming { pullAnewMs: number; checksPollMs: number }

export const HOSTING_TIMING: HostingTiming = { pullAnewMs: 10_000, checksPollMs: 30_000 };
let timing: HostingTiming = HOSTING_TIMING;

export const hostingTiming = (): HostingTiming => timing;
export const timeHosting = (asked: Partial<HostingTiming>): void => { timing = { ...HOSTING_TIMING, ...asked }; };
