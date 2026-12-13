import { useState } from 'react';

export function useBusy(notify: (m: string) => void) {
  const [busy, setBusy] = useState(false);
  const run = <T,>(work: () => Promise<T>, then: (value: T) => void) => {
    setBusy(true);
    work().then(then).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return { busy, run };
}
