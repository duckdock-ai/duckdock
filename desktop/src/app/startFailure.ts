import { UPDATE_REPOSITORY } from './feed.js';
import type { DesktopText } from './texts.js';

export const RELEASES_PAGE = `https://github.com/${UPDATE_REPOSITORY.owner}/${UPDATE_REPOSITORY.repo}/releases/latest`;

export interface StartFailure { newerData: boolean; log: string }
export type StartFailureAction = { kind: 'releases' | 'details' | 'quit'; label: string };
export interface StartFailureNotice { message: string; detail: string; actions: StartFailureAction[] }

export function startFailureNotice(text: DesktopText, failure: StartFailure, withDetails: boolean): StartFailureNotice {
  const quit: StartFailureAction = { kind: 'quit', label: text.quit };
  if (!failure.newerData) return { message: text.serverFailedTitle, detail: text.serverFailedDetail(failure.log), actions: [quit] };
  const releases: StartFailureAction = { kind: 'releases', label: text.openReleases };
  if (withDetails) return { message: text.newerData, detail: failure.log, actions: [releases, quit] };
  return { message: text.newerData, detail: '', actions: [releases, { kind: 'details', label: text.showDetails }, quit] };
}
