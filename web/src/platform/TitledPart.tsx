import type { ReactNode } from 'react';
import { Text } from '@astryxdesign/core/Text';

export function TitledPart({ className, title, hint, children }: { className: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className={className}>
      <header><Text weight="semibold">{title}</Text>{hint && <Text type="supporting" color="secondary">{hint}</Text>}</header>
      {children}
    </section>
  );
}
