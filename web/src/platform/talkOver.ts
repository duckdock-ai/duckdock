import { useEffect, useState } from 'react';

const ASKED = 'duckdock-talk-over';
let waiting: string | null = null;

export function askTalkOver(taskId: string) {
  waiting = taskId;
  window.dispatchEvent(new Event(ASKED));
}

export function useTalkOver(taskId: string): [boolean, () => void] {
  const [talking, setTalking] = useState(false);
  useEffect(() => {
    const take = () => { if (waiting !== taskId) return; waiting = null; setTalking(true); };
    take();
    window.addEventListener(ASKED, take);
    return () => window.removeEventListener(ASKED, take);
  }, [taskId]);
  return [talking, () => setTalking(false)];
}
