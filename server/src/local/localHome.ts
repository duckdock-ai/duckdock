import { join } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';

export const modelsDir = (): string => join(DUCKDOCK_HOME, 'models');
export const runtimesDir = (): string => join(DUCKDOCK_HOME, 'runtimes');
export const partialsDir = (): string => join(runtimesDir(), 'partials');
export const stagingDir = (): string => join(runtimesDir(), 'staging');
export const enginesDir = (): string => join(runtimesDir(), 'engine');
export const jobsFile = (): string => join(runtimesDir(), 'jobs.json');
