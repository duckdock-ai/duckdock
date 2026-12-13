import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';

interface Props { label: string; items: DropdownMenuOption[]; alignment?: 'start' | 'end'; menuWidth?: number; menuMaxHeight?: number }
export function More({ label, items, alignment, menuWidth, menuMaxHeight }: Props) {
  return <span className="more"><DropdownMenu button={{ label: '⋯', 'aria-label': label, variant: 'ghost', size: 'sm' }} hasChevron={false} items={items} alignment={alignment} menuWidth={menuWidth} menuMaxHeight={menuMaxHeight} /></span>;
}
