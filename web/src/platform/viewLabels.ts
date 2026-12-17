import type { PanelView } from '../../../server/src/platform/screens.shared';
import type { Dict } from './i18n';

export const viewLabels = (t: Dict): Record<PanelView, string> => ({ settings: t.settings.title, mine: t.app.tabMine, state: t.projectState.tab, week: t.week.tab, live: t.app.tabLive, board: t.app.tabBoard, pipelines: t.app.tabPipelines, agents: t.agents.title, memory: t.memory.title, review: t.review.tab, pulls: t.pulls.tab, evals: t.evals.tab, code: t.code.tab, customize: t.app.tabCustomize });
