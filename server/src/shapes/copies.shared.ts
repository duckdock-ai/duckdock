export const KEEP_COPIES = -1;
export const FIRST_COPY_DAYS = 1;
export const keepsCopies = (days: number | undefined): boolean => days === undefined || days === KEEP_COPIES;
