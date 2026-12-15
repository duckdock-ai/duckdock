import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { pageLink } from '../../../server/src/knowledge/links.shared';
import { newRequestId } from '../platform/requestId';

const REMARK_ROWS = 4;

export function ReturnPage({ projectId, page, notify }: { projectId: string; page: { id: string; title: string }; notify: (m: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [remark, setRemark] = useState('');
  const send = () => api(`/projects/${projectId}/chat`, 'POST', { text: t.memory.returnedText(page.title, pageLink(projectId, page.id), remark.trim()), request_id: newRequestId() })
    .then(() => { setOpen(false); setRemark(''); notify(t.memory.returnedSent); })
    .catch((e: Error) => notify(e.message));
  return (
    <>
      <Button variant="ghost" size="sm" label={t.memory.returnPage} onClick={() => setOpen(true)} />
      {open && (
        <Dialog isOpen onOpenChange={(next) => !next && setOpen(false)} purpose="form" width={480} padding={4}>
          <DialogHeader title={t.memory.returnTitle(page.title)} subtitle={t.memory.returnHint} onOpenChange={() => setOpen(false)} />
          <div className="form-body">
            <TextArea label={t.memory.remark} value={remark} rows={REMARK_ROWS} hasAutoFocus onChange={setRemark} />
            <div className="row end">
              <Button variant="ghost" label={t.common.cancel} onClick={() => setOpen(false)} />
              <Button variant="primary" label={t.memory.returnSend} isDisabled={!remark.trim()} onClick={() => { void send(); }} />
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
