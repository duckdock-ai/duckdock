interface Ordered { updated: number; waiting?: object | null }
export const columnOrder = (a: Ordered, b: Ordered): number => Number(!!b.waiting) - Number(!!a.waiting) || a.updated - b.updated;
