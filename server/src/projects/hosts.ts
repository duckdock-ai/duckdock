import { z } from 'zod';
import { listOf, readJson } from '../platform/stored.js';

export const allowedHosts = (project: { hosts: string }): string[] => readJson(project.hosts, listOf(z.string()), []);
