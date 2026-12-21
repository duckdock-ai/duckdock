import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { command, type PluginShown } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { useBusy } from '../platform/useBusy';
import { PluginDetail, type DetailView, type RelatedView } from './PluginDetail';
import { notesOf, partsOf, runsOf, type Contents, type Installed, type Offered } from './StandardPlugins';

type Notify = (m: string) => void;
const RELATED_COUNT = 3;
const dialectOf = (t: Dict, dialect: string) => t.standard.dialects[dialect] ?? dialect;

export function standardView(t: Dict, one: Installed): DetailView {
  return {
    kind: 'standard', id: one.id, name: one.name, version: one.version, description: one.description ?? '', described: one.described,
    badges: [dialectOf(t, one.dialect), one.marketplace], installed: one.installed, commit: one.sha, parts: partsOf(t, one), runsCode: one.runsCode, notes: notesOf(t, one), runs: runsOf(t, one),
  };
}

export function ownView(t: Dict, plugin: PluginShown): DetailView {
  const parts = [
    { title: t.pluginDetail.parts.steps, items: plugin.steps }, { title: t.pluginDetail.parts.tools, items: plugin.tools }, { title: t.pluginDetail.parts.commands, items: plugin.commands },
    { title: t.pluginDetail.parts.hooks, items: plugin.hooks }, { title: t.pluginDetail.parts.tasks, items: plugin.tasks ?? [] }, { title: t.pluginDetail.parts.services, items: plugin.services },
    { title: t.pluginDetail.parts.performs, items: plugin.performs }, { title: t.pluginDetail.parts.formats, items: plugin.formats ?? [] },
  ];
  return { kind: 'duckdock', id: plugin.id, name: plugin.name, version: plugin.version, description: plugin.about, described: plugin.described, badges: [plugin.source === 'folder' ? t.pluginsPage.duckdock : t.pluginsPage.shipped], parts };
}

export function offerView(t: Dict, offer: Offered, contents: Contents | null): DetailView {
  return {
    kind: 'market', id: `${offer.name}@${offer.marketplace}`, name: offer.name, version: offer.version || contents?.version || '', description: offer.description || contents?.description || '',
    described: contents?.described ?? offer.described, badges: [...(contents ? [dialectOf(t, contents.dialect)] : []), offer.marketplace, ...(offer.category ? [offer.category] : [])],
    parts: contents ? partsOf(t, contents) : [], runsCode: contents?.runsCode, notes: contents ? notesOf(t, contents) : [t.common.loading], runs: contents ? runsOf(t, contents) : [],
  };
}

export function relatedOffers(offered: Offered[], view: DetailView, open: (offer: Offered) => void): RelatedView[] {
  const tags = new Set(view.described?.keywords ?? []);
  const category = offered.find((one) => `${one.name}@${one.marketplace}` === view.id)?.category;
  return offered
    .filter((one) => `${one.name}@${one.marketplace}` !== view.id && one.name !== view.name && one.supported)
    .filter((one) => (category && one.category === category) || (one.described?.keywords ?? []).some((tag) => tags.has(tag)) || one.marketplace === view.badges.find((badge) => offered.some((o) => o.marketplace === badge)))
    .slice(0, RELATED_COUNT)
    .map((one) => ({ key: `${one.marketplace}/${one.name}`, name: one.name, kind: 'market', id: `${one.name}@${one.marketplace}`, logo: one.described?.logo ?? '', brandColor: one.described?.brandColor ?? '', open: () => open(one) }));
}

export function OfferDetail({ offer, offered, onPick, onClose, onDone, notify }: { offer: Offered; offered: Offered[]; onPick: (offer: Offered) => void; onClose: () => void; onDone: () => void; notify: Notify }) {
  const t = useT();
  const [contents, setContents] = useState<Contents | null>(null);
  const { busy, run } = useBusy(notify);
  useEffect(() => {
    let alive = true;
    command<Contents>('standard.inspect', { marketplace: offer.marketplace, plugin: offer.name }).then((got) => { if (alive) setContents(got); }).catch((e: Error) => notify(e.message));
    return () => { alive = false; };
  }, [offer, notify]);
  const install = () => run(() => command('standard.install', { marketplace: offer.marketplace, plugin: offer.name }), () => { notify(t.standard.installed(offer.name)); onDone(); });
  const view = offerView(t, offer, contents);
  return (
    <PluginDetail
      view={view} onClose={onClose} related={relatedOffers(offered, view, onPick)}
      action={offer.installed ? <Button size="sm" variant="secondary" label={t.standard.have} isDisabled /> : <Button size="sm" variant="primary" label={t.standard.install} isLoading={busy} isDisabled={!contents || busy} onClick={install} />}
    />
  );
}
