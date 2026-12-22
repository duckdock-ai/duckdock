import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Link } from '@astryxdesign/core/Link';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import type { FitVerdict, LocalCatalog, LocalJob, LocalMachine, LocalModelRow } from '../../../server/src/local/local.shared';
import type { Connection } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { runLocal, setupJob, useLocalJobs } from './localHooks';
import { FoundServers } from './OwnAddress';

type Notify = (m: string) => void;

const GB = 1_073_741_824;
const MB = 1_048_576;
const MINUTE_S = 60;
const PERCENT = 100;
const TOKENS_PER_K = 1024;
const TOKENS_PER_M = 1_048_576;
const DOT: Record<FitVerdict, 'success' | 'warning' | 'error'> = { gpu_large: 'success', gpu: 'success', ram: 'warning', none: 'error' };

export const sizeOf = (t: Dict, bytes: number) => t.models.local.gb((bytes / GB).toFixed(1));
export const tokensOf = (t: Dict, count: number) => (count >= TOKENS_PER_M ? t.models.local.tokensM(Math.round(count / TOKENS_PER_M)) : t.models.local.tokensK(Math.round(count / TOKENS_PER_K)));
const shared = (machine: LocalMachine) => machine.memory !== 'gpu';

function machineLine(t: Dict, machine: LocalMachine): string {
  const words = t.models.local.machine;
  if (machine.memory === 'gpu') return words.gpu(machine.gpu_name, sizeOf(t, machine.gpu_bytes), sizeOf(t, machine.ram_bytes));
  if (machine.memory === 'unified') return words.unified(machine.gpu_name || machine.processor, sizeOf(t, machine.gpu_bytes));
  return words.processor(machine.processor, sizeOf(t, machine.ram_bytes));
}

function verdictText(t: Dict, row: LocalModelRow, machine: LocalMachine): string {
  const words = t.models.local;
  return shared(machine) && (row.verdict === 'gpu' || row.verdict === 'gpu_large') ? words.unifiedVerdicts[row.verdict] : words.verdicts[row.verdict];
}

function whyText(t: Dict, row: LocalModelRow, machine: LocalMachine): string {
  const why = t.models.local.why;
  const need = sizeOf(t, row.need_bytes);
  const usable = sizeOf(t, machine.usable_bytes);
  if (row.verdict === 'ram') return why.ram(need, usable);
  if (row.verdict === 'none') return shared(machine) ? why.noneShared(need, usable) : why.none(need, usable, sizeOf(t, machine.ram_bytes));
  const disk = row.download_bytes - row.weights_bytes;
  return why.fits(need, sizeOf(t, row.weights_bytes), tokensOf(t, row.start_window), usable) + (disk > 0 ? why.onDisk(sizeOf(t, disk)) : '');
}

function windowText(t: Dict, row: LocalModelRow): string {
  const words = t.models.local;
  if (row.verdict === 'none' || row.start_window >= row.native_window) return words.windowFull(tokensOf(t, row.native_window));
  return words.windowGrows(tokensOf(t, row.start_window), tokensOf(t, row.native_window));
}

function sizeText(t: Dict, row: LocalModelRow): string {
  const words = t.models.local;
  const disk = row.downloaded ? words.sizeDownloaded(sizeOf(t, row.download_bytes)) : words.size(sizeOf(t, row.download_bytes));
  return row.weights_bytes < row.download_bytes ? words.sizeLoaded(sizeOf(t, row.weights_bytes), disk) : disk;
}

export function jobLine(t: Dict, job: LocalJob): string {
  const words = t.models.local.job;
  const parts = [words.phases[job.phase]];
  if (job.total_bytes > 0) parts.push(words.bytes(sizeOf(t, job.done_bytes), sizeOf(t, job.total_bytes)));
  if (job.status === 'running' && job.bytes_per_second) parts.push(words.rate(Math.round(job.bytes_per_second / MB)));
  if (job.status === 'running' && job.seconds_left !== null) parts.push(job.seconds_left < MINUTE_S ? words.underMinute : words.minutesLeft(Math.round(job.seconds_left / MINUTE_S)));
  return parts.join(' · ');
}

export const jobPercent = (job: LocalJob) => (job.total_bytes > 0 ? Math.round((job.done_bytes / job.total_bytes) * PERCENT) : 0);
const barVariant = (job: LocalJob) => (job.status === 'failed' ? 'error' : job.status === 'paused' ? 'neutral' : 'accent');

export function SetupProgress({ job, notify }: { job: LocalJob; notify: Notify }) {
  const t = useT();
  const words = t.models.local.job;
  const act = (name: string) => { void runLocal(name, { id: job.id }).catch((e: Error) => notify(e.message)); };
  const stopped = job.status === 'paused' || job.status === 'failed';
  return (
    <div className="local-job">
      <ProgressBar label={words.phases[job.phase]} isLabelHidden value={jobPercent(job)} variant={barVariant(job)} isIndeterminate={job.status === 'running' && job.total_bytes === 0} />
      <span className="row">
        <span className="grow"><Text type="supporting" color="secondary">{job.status === 'paused' ? words.paused(jobLine(t, job)) : jobLine(t, job)}</Text></span>
        {stopped ? <Button size="sm" variant="primary" label={job.status === 'failed' ? words.retry : words.resume} onClick={() => act('local.job_resume')} /> : <Button size="sm" label={words.pause} onClick={() => act('local.job_pause')} />}
        <Button size="sm" variant="ghost" label={words.cancel} onClick={() => act('local.job_cancel')} />
      </span>
      {job.status === 'failed' && <Text type="supporting" wordBreak="break-word">{words.failed(job.error)}</Text>}
      {job.status === 'paused' && <Text type="supporting" color="secondary">{words.pausedHint}</Text>}
      {job.status === 'running' && <Text type="supporting" color="secondary">{words.keepWorking}</Text>}
    </div>
  );
}

function SetUp({ row, busy, notify }: { row: LocalModelRow; busy: boolean; notify: Notify }) {
  const t = useT();
  const start = () => { void runLocal('local.setup', { model_id: row.id }).catch((e: Error) => notify(e.message)); };
  if (row.verdict === 'none') return null;
  return (
    <span className="row">
      <Button size="sm" variant={row.recommended ? 'primary' : 'secondary'} label={row.downloaded ? t.models.local.useIt : t.models.local.setUp(sizeOf(t, row.download_bytes))} isDisabled={busy} onClick={start} />
      {row.recommended && <Text type="supporting" color="secondary">{row.downloaded ? t.models.local.useHint : t.models.local.setUpHint}</Text>}
    </span>
  );
}

function ModelRow({ row, machine, job, busy, notify }: { row: LocalModelRow; machine: LocalMachine; job: LocalJob | undefined; busy: boolean; notify: Notify }) {
  const t = useT();
  return (
    <section className={`model-row local-model${row.recommended ? ' picked' : ''}`} aria-label={row.name}>
      <div className="model-row-head">
        <span className="plugin-text">
          <span className="local-model-name"><Text weight="semibold" maxLines={1}>{row.name}</Text>{row.recommended && <Badge variant="success" label={t.models.local.recommended} />}</span>
          <Text type="supporting" color="secondary" maxLines={2}>{row.description}</Text>
        </span>
        <Tooltip content={whyText(t, row, machine)}>
          <span className="local-model-verdict"><StatusDot variant={DOT[row.verdict]} label={verdictText(t, row, machine)} /><span className="local-model-verdict-text"><Text weight="medium">{verdictText(t, row, machine)}</Text>{row.verdict !== 'none' && <Text type="supporting" color="secondary">{t.models.local.speeds[row.speed]}</Text>}</span></span>
        </Tooltip>
      </div>
      <div className="model-row-note">
        {row.recommended && !job && <Text type="supporting">{t.models.local.reasons[row.recommended]}</Text>}
        <Text type="supporting" color="secondary">{t.models.local.facts(sizeText(t, row), windowText(t, row))} · <span className="local-license"><Link href={row.license_url} isExternalLink newTabLabel={t.models.local.licenseOpens}>{row.license}</Link></span></Text>
        {!row.license_open && <Text type="supporting" color="secondary">{t.models.local.readLicense}</Text>}
        {job ? <SetupProgress job={job} notify={notify} /> : <SetUp row={row} busy={busy} notify={notify} />}
      </div>
    </section>
  );
}

function NoPick({ catalog }: { catalog: LocalCatalog }) {
  const t = useT();
  const smallest = Math.min(...catalog.models.map((row) => row.need_bytes));
  return (
    <div className="model-empty">
      <Text weight="semibold">{t.models.local.none.title}</Text>
      <Text type="supporting" color="secondary">{t.models.local.none.detail(sizeOf(t, smallest))}</Text>
    </div>
  );
}

function foldLabel(t: Dict, rows: LocalModelRow[]): string {
  const fit = rows.filter((row) => row.verdict !== 'none').length;
  const big = rows.length - fit;
  return [fit ? t.models.local.moreFit(fit) : '', big ? t.models.local.needBigger(big) : ''].filter(Boolean).join(' · ');
}

function Others({ rows, machine, job, notify }: { rows: LocalModelRow[]; machine: LocalMachine; job: LocalJob | undefined; notify: Notify }) {
  const t = useT();
  if (!rows.length) return null;
  return (
    <Collapsible className="local-more" defaultIsOpen={false} trigger={<Text weight="medium">{foldLabel(t, rows)}</Text>}>
      <div className="local-more-rows">{rows.map((row) => <ModelRow key={row.id} row={row} machine={machine} job={job?.target === row.id ? job : undefined} busy={!!job} notify={notify} />)}</div>
    </Collapsible>
  );
}

export function LocalModels({ catalog, runningModel, connections, notify }: { catalog: LocalCatalog | null; runningModel: string | null; connections: Connection[]; notify: Notify }) {
  const t = useT();
  const jobs = useLocalJobs(notify);
  const job = setupJob(jobs);
  const picked = catalog?.models.find((row) => row.recommended);
  const running = catalog?.models.find((row) => row.id === runningModel);
  const lead = job ? catalog?.models.find((row) => row.id === job.target) : running ? undefined : picked;
  const others = (catalog?.models ?? []).filter((row) => row !== lead && row !== running).sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended));
  return (
    <div className="local-models">
      <Text type="label">{t.models.local.title}</Text>
      {!catalog && <Text color="secondary">{t.models.local.loading}</Text>}
      {catalog && (
        <div className="local-machine">
          <Text weight="medium" wordBreak="break-word">{machineLine(t, catalog.machine)}</Text>
          <Text type="supporting" color="secondary">{catalog.machine.gpu_known ? t.models.local.machine.usable(sizeOf(t, catalog.machine.usable_bytes)) : t.models.local.machine.unknown}</Text>
        </div>
      )}
      <FoundServers connections={connections} notify={notify} />
      {running && !job && <Text type="supporting" color="secondary">{t.models.local.runningNow(running.name)}</Text>}
      {catalog && !running && !lead && <NoPick catalog={catalog} />}
      {catalog && lead && <ModelRow row={lead} machine={catalog.machine} job={job} busy={!!job} notify={notify} />}
      {catalog && <Others rows={others} machine={catalog.machine} job={job} notify={notify} />}
    </div>
  );
}
