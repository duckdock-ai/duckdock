import { mount } from '../host.js';
import { dockSteps } from './dockSteps.js';
import { coreServices } from './coreServices.js';
import { coreSteps } from './coreSteps.js';

mount(coreSteps, 'core');
mount(dockSteps, 'core');
mount(coreServices, 'core');
