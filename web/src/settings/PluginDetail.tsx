import type { ReactNode } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import type { Described } from '../platform/api';
import { useT } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';

export type ImageKind = 'duckdock' | 'standard' | 'market';
export interface DetailPart { title: string; items: string[] }
export interface DetailView {
  kind: ImageKind; id: string; name: string; version: string; description: string;
  described?: Described | undefined; badges: string[]; icon?: string | undefined;
  installed?: number | undefined; commit?: string | undefined; parts: DetailPart[]; runsCode?: boolean | undefined; notes?: string[]; runs?: string[];
}
export interface RelatedView { key: string; name: string; kind: ImageKind; id: string; logo: string; brandColor: string; open: () => void }

const DIALOG_WIDTH = 680;
const COMMIT_CHARS = 8;
const ACCENTS = ['#5b8def', '#e0795b', '#3fae8c', '#b07be0', '#d9a441', '#e05b8d', '#4fb0c6'];
const LOCAL = 'file:';

export const imageUrl = (kind: ImageKind, id: string, image: string): string => (image.startsWith(LOCAL) ? `/api/plugin-images/${kind}/${encodeURIComponent(id)}/${image.slice(LOCAL.length)}` : image);
const accentOf = (name: string, brand: string) => brand || (ACCENTS[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % ACCENTS.length] ?? '');

export function PluginMark({ kind, id, name, logo, icon, brandColor, size = 'md' }: { kind: ImageKind; id: string; name: string; logo: string; icon?: string | undefined; brandColor: string; size?: 'md' | 'lg' }) {
  if (logo) return <img className={`plugin-logo ${size}`} src={imageUrl(kind, id, logo)} alt="" />;
  if (icon) return <ServiceIcon icon={icon} name={name} />;
  return <span className={`plugin-initial ${size}`} style={{ background: accentOf(name, brandColor) }} aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>;
}

function Cover({ view }: { view: DetailView }) {
  const d = view.described;
  const shot = d?.screenshots[0];
  if (shot) return <img className="plugin-cover" src={imageUrl(view.kind, view.id, shot)} alt="" />;
  return (
    <div className="plugin-cover blank" style={{ ['--plugin-accent' as string]: accentOf(view.name, d?.brandColor ?? '') }}>
      <PluginMark kind={view.kind} id={view.id} name={view.name} logo={d?.logo ?? ''} icon={view.icon} brandColor={d?.brandColor ?? ''} size="lg" />
    </div>
  );
}

function Facts({ view }: { view: DetailView }) {
  const t = useT();
  const d = view.described;
  const rows: [string, ReactNode][] = [
    [t.pluginDetail.license, d?.license],
    [t.pluginDetail.installed, view.installed ? new Date(view.installed).toLocaleDateString(t.time.locale, { dateStyle: 'medium' }) : ''],
    [t.pluginDetail.commit, view.commit ? <code>{view.commit.slice(0, COMMIT_CHARS)}</code> : ''],
  ];
  const shown = rows.filter(([, value]) => value);
  return shown.length ? <dl className="plugin-facts">{shown.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null;
}

function Links({ described }: { described?: Described | undefined }) {
  const t = useT();
  if (!described?.repository && !described?.homepage) return null;
  return (
    <div className="plugin-links">
      {described.repository && <Link hasUnderline href={described.repository} target="_blank" rel="noopener noreferrer">{t.pluginDetail.repository}</Link>}
      {described.homepage && <Link hasUnderline href={described.homepage} target="_blank" rel="noopener noreferrer">{t.pluginDetail.docs}</Link>}
    </div>
  );
}

function Related({ related }: { related: RelatedView[] }) {
  const t = useT();
  if (!related.length) return null;
  return (
    <section className="plugin-related">
      <Text type="label">{t.pluginDetail.related}</Text>
      <div className="plugin-related-grid">
        {related.map((one) => (
          <button key={one.key} type="button" className="plugin-related-tile" onClick={one.open}>
            <span className="plugin-related-art" style={{ ['--plugin-accent' as string]: accentOf(one.name, one.brandColor) }}><PluginMark kind={one.kind} id={one.id} name={one.name} logo={one.logo} brandColor={one.brandColor} /></span>
            <Text weight="medium" maxLines={1}>{one.name}</Text>
          </button>
        ))}
      </div>
    </section>
  );
}

interface Props { view: DetailView; action?: ReactNode; management?: ReactNode; related?: RelatedView[]; onClose: () => void }
export function PluginDetail({ view, action, management, related = [], onClose }: Props) {
  const t = useT();
  const d = view.described;
  const meta = [d?.author, view.version ? `v${view.version}` : ''].filter(Boolean).join(' · ');
  const chips = [...view.badges, ...(d?.keywords ?? [])];
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="info" width={DIALOG_WIDTH} maxHeight="90dvh" padding={0}>
      <Layout
        header={<div className="plugin-detail-head"><DialogHeader title={view.name} {...(meta ? { subtitle: meta } : {})} {...(action ? { endContent: action } : {})} onOpenChange={onClose} /></div>}
        content={
          <LayoutContent padding={0} label={view.name}>
        <Cover view={view} />
        <div className="plugin-detail-body">
          <Links described={d} />
          {view.description && <Text>{view.description}</Text>}
          {d?.longDescription && d.longDescription !== view.description && <Text color="secondary">{d.longDescription}</Text>}
          {chips.length > 0 && <div className="plugin-chips">{chips.map((chip) => <Badge key={chip} variant="neutral" label={chip} />)}</div>}
          <Facts view={view} />
          {management && <section className="plugin-manage">{management}</section>}
          {view.runsCode && <div className="standard-warning"><Text type="supporting">{t.standard.runsCode}</Text></div>}
          {view.parts.filter((part) => part.items.length).map((part) => (
            <section key={part.title} className="plugin-part">
              <Text type="label">{part.title} · {part.items.length}</Text>
              <div className="plugin-chips">{part.items.map((item) => <code key={item} className="plugin-item">{item}</code>)}</div>
            </section>
          ))}
          {!!view.runs?.length && (
            <section className="plugin-part plugin-runs">
              <Text type="label">{t.standard.whereTitle}</Text>
              {view.runs.map((line) => <Text key={line} type="supporting" color="secondary">{line}</Text>)}
            </section>
          )}
          {(view.notes ?? []).map((note) => <Text key={note} type="supporting" color="secondary">{note}</Text>)}
          <Text type="supporting" color="secondary">{t.pluginDetail.hint}</Text>
          <Related related={related} />
        </div>
          </LayoutContent>
        }
      />
    </Dialog>
  );
}
