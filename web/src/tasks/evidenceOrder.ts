export const troubleFirst = <E extends { state: string }>(evidence: E[]): E[] => [...evidence.filter((one) => one.state !== 'passed'), ...evidence.filter((one) => one.state === 'passed')];
