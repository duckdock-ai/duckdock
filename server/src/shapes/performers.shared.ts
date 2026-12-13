export const PERFORMER = { agent: 'agent', dock: 'dock', human: 'human' } as const;
export type Performer = (typeof PERFORMER)[keyof typeof PERFORMER];
interface Performed { performer: string }
export const byAgent = (type: Performed | undefined): boolean => type?.performer === PERFORMER.agent;
export const byDock = (type: Performed | undefined): boolean => type?.performer === PERFORMER.dock;
export const byHuman = (type: Performed | undefined): boolean => type?.performer === PERFORMER.human;
export const soloAgent = (type: (Performed & { group?: boolean }) | undefined): boolean => byAgent(type) && type?.group !== true;

export const canTurnOff = (type: { performer: string; outcomes: readonly { id: string }[] } | undefined): boolean => !!type && type.performer === PERFORMER.dock && type.outcomes.some((o) => o.id === 'pass');
