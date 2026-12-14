import { definePlugin } from '../plugin.js';
import { CORE_STEP_TYPES } from './coreStepTypes.js';

export const coreSteps = definePlugin({
  id: 'duckdock.steps',
  name: 'Step types',
  register(api) { for (const type of CORE_STEP_TYPES) api.step(type); },
});
