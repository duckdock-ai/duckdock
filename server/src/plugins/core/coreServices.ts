import { definePlugin } from '../plugin.js';
import { discord, slack, telegram } from '../../services/catalog/chats.js';
import { github } from '../../services/catalog/github.js';
import { gitlab } from '../../services/catalog/gitlab.js';
import { EXAMPLES } from '../../services/catalog/examples/index.js';
import { withExamples } from '../../services/catalog/examples/shape.js';
import { excel, files, microsoft } from '../../services/catalog/microsoft.js';
import { plainServices } from '../../services/catalog/plain.js';
import { jira, linear, notion } from '../../services/catalog/trackers.js';

export const CORE_SERVICES = [github, gitlab, linear, jira, notion, slack, telegram, discord, microsoft, ...plainServices].map((spec) => withExamples(spec, EXAMPLES[spec.id]));
export const CORE_PRODUCTS = [excel, files].map((spec) => withExamples(spec, EXAMPLES[spec.id]));

export const coreServices = definePlugin({
  id: 'duckdock.services',
  name: 'Services',
  register(api) {
    for (const spec of CORE_SERVICES) api.service(spec);
    for (const spec of CORE_PRODUCTS) api.product(spec);
  },
});
