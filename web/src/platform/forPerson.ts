export const forSomeoneElse = (person: string | null | undefined, me: string | null): boolean => !!person && !!me && person !== me;
