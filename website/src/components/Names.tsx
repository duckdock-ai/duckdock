import type { ReactNode } from 'react';

export function Label({ children }: { children: ReactNode }): ReactNode {
  return <span className="ui-label">{children}</span>;
}

export function Setting({ children }: { children: ReactNode }): ReactNode {
  return <code className="setting-key">{children}</code>;
}
