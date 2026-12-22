const noted: string[] = [];

export const noteBreach = (what: string): void => { noted.push(what); };

export const takeBreaches = (): string[] => noted.splice(0);
