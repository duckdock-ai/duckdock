export interface Box { top: number; bottom: number; left: number; right: number }
interface Placed { left: number; right: number; height: number }

const across = (bar: Box, toast: Placed) => bar.left < toast.right && bar.right > toast.left;

export function clearOfBars(panel: { bottom: number }, toast: Placed, base: number, bars: Box[], gap: number): number {
  let lifted = base;
  for (const bar of [...bars].sort((a, b) => b.bottom - a.bottom)) {
    const bottom = panel.bottom - lifted;
    if (across(bar, toast) && bar.top < bottom && bar.bottom > bottom - toast.height) lifted = panel.bottom - bar.top + gap;
  }
  return lifted;
}

