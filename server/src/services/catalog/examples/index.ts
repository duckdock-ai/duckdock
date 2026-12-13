import { discordExamples, slackExamples, telegramExamples } from './chats.js';
import { githubExamples } from './github.js';
import { gitlabExamples } from './gitlab.js';
import { excelExamples, filesExamples } from './microsoft.js';
import type { Examples } from './shape.js';
import { jiraExamples, linearExamples, notionExamples } from './trackers.js';

export const EXAMPLES: Record<string, Examples> = {
  github: githubExamples, gitlab: gitlabExamples, linear: linearExamples, jira: jiraExamples, notion: notionExamples,
  slack: slackExamples, telegram: telegramExamples, discord: discordExamples, 'microsoft.excel': excelExamples, 'microsoft.files': filesExamples,
};
