const NOTICE_SHARE = 0.9;

export const noticeTurn = (max: number): number => Math.min(Math.ceil(max * NOTICE_SHARE), max - 1);

export const noticeDue = (used: number, max: number, noticed: boolean): boolean => !noticed && max > 1 && used >= noticeTurn(max);
