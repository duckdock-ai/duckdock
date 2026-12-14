export type WalkStep = { kind: 'field'; key: string } | { kind: 'open'; door: string } | { kind: 'back'; door: string };

export function draftWalk(keys: readonly string[], doorOf: (key: string) => string | undefined): WalkStep[] {
  const stretches: { door: string | undefined; keys: string[] }[] = [];
  for (const key of keys) {
    const door = doorOf(key);
    const same = stretches.find((one) => one.door === door);
    if (same) same.keys.push(key);
    else stretches.push({ door, keys: [key] });
  }
  return stretches.flatMap(({ door, keys: inside }): WalkStep[] => {
    const fields = inside.map((key): WalkStep => ({ kind: 'field', key }));
    return door ? [{ kind: 'open', door }, ...fields, { kind: 'back', door }] : fields;
  });
}
