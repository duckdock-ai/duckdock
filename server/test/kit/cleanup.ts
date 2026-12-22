const removed: string[] = [];

export const removeAtExit = (path: string): void => { removed.push(path); };
export const removedAtExit = (): string[] => [...removed];
