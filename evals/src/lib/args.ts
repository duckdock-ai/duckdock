export function option(name: string): string | undefined {
  const given = process.argv.slice(2).find((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
  if (given === undefined) return undefined;
  return given.slice(`--${name}=`.length);
}

export const flag = (name: string): boolean => option(name) !== undefined;
