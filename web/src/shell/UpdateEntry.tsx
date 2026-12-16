import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Popover } from '@astryxdesign/core/Popover';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { useDesktopUpdates } from '../platform/desktop';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { updateOfferOf } from '../platform/updateOffer';

export function UpdateEntry() {
  const words = useT().updates;
  const desktop = useDesktopUpdates();
  const [open, setOpen] = useState(false);
  const offer = desktop ? updateOfferOf(desktop.state) : null;
  if (!desktop || !offer) return null;
  const ready = offer.step === 'restart';
  const title = ready ? words.noticeReady(offer.version) : words.noticeAvailable(offer.version);
  const card = (
    <div className="update-entry">
      <Text weight="semibold">{title}</Text>
      {offer.step === 'download' && <Text type="supporting" color="secondary">{words.noticeAvailableBody}</Text>}
      {ready && <Text type="supporting" color="secondary">{words.noticeReadyBody}</Text>}
      {offer.step === 'downloading' && <ProgressBar label={words.downloading(offer.version, offer.percent ?? 0)} value={offer.percent ?? 0} />}
      {offer.unquarantine && (
        <div className="update-entry-unsigned">
          <Text type="supporting" color="secondary">{words.unquarantine}</Text>
          <code className="update-command">{offer.unquarantine}</code>
        </div>
      )}
      {offer.step !== 'downloading' && (
        <div className="update-entry-actions">
          <Button size="sm" variant="primary" label={ready ? words.restart : words.download} onClick={() => { setOpen(false); desktop.apply(); }} />
        </div>
      )}
    </div>
  );
  return (
    <Popover content={card} isOpen={open} onOpenChange={setOpen} placement="end" alignment="end">
      <button type="button" className="update-mark" aria-label={title} title={title}>
        <NavIcon name="update" />
        <span className="update-dot" aria-hidden="true" />
      </button>
    </Popover>
  );
}
