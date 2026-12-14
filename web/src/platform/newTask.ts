import { useEffect } from 'react';

const ASKED = 'duckdock-new-task';
let waiting: string | null = null;

export function askNewTask(route: string) {
  waiting = route;
  window.dispatchEvent(new Event(ASKED));
}

export function useNewTaskAsk(open: (route: string) => void) {
  useEffect(() => {
    const take = () => {
      if (waiting === null) return;
      const route = waiting;
      waiting = null;
      open(route);
    };
    take();
    window.addEventListener(ASKED, take);
    return () => window.removeEventListener(ASKED, take);
  }, [open]);
}
