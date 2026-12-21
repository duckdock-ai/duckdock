interface Named { name: string }
export interface Parted { name: string; skills?: Named[] | undefined; commands?: Named[] | undefined }

const byLength = (a: string, b: string) => a.length - b.length || a.localeCompare(b);

export function triedPart(plugin: Parted): string {
  const names = [...(plugin.skills ?? []), ...(plugin.commands ?? [])].map((one) => one.name);
  if (names.includes(plugin.name)) return plugin.name;
  const leading = names.filter((name) => plugin.name.startsWith(name)).sort(byLength).at(-1);
  return leading ?? [...names].sort(byLength)[0] ?? '';
}
