type FetchMany<T> = (ids: string[]) => Promise<Record<string, T>>;
interface Asked<T> { id: string; resolve: (value: T) => void; reject: (error: unknown) => void }

export function askedTogether<T>(fetchMany: FetchMany<T>, missing: T): (id: string) => Promise<T> {
  let waiting: Asked<T>[] = [];
  const send = () => {
    const asked = waiting;
    waiting = [];
    fetchMany([...new Set(asked.map((one) => one.id))]).then(
      (got) => { for (const one of asked) one.resolve(got[one.id] ?? missing); },
      (error: unknown) => { for (const one of asked) one.reject(error); },
    );
  };
  return (id) => new Promise<T>((resolve, reject) => {
    if (!waiting.length) queueMicrotask(send);
    waiting.push({ id, resolve, reject });
  });
}
