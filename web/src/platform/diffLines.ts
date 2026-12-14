export function diffLines(before: string, after: string): { sign: ' ' | '+' | '-'; text: string }[] {
  const a = before.split('\n'), b = after.split('\n');
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  const cell = (i: number, j: number) => lcs[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    const row = lcs[i] ?? [];
    for (let j = b.length - 1; j >= 0; j--) row[j] = a[i] === b[j] ? cell(i + 1, j + 1) + 1 : Math.max(cell(i + 1, j), cell(i, j + 1));
  }
  const out: { sign: ' ' | '+' | '-'; text: string }[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ sign: ' ', text: a[i] ?? '' }); i++; j++; }
    else if (cell(i + 1, j) >= cell(i, j + 1)) out.push({ sign: '-', text: a[i++] ?? '' });
    else out.push({ sign: '+', text: b[j++] ?? '' });
  }
  while (i < a.length) out.push({ sign: '-', text: a[i++] ?? '' });
  while (j < b.length) out.push({ sign: '+', text: b[j++] ?? '' });
  return out;
}
