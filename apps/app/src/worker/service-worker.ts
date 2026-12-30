import { showNotices } from './show-notices.ts';
import type { WorkerScope } from './worker-scope.ts';

const isWorker = (scope: unknown): scope is WorkerScope =>
  typeof scope === 'object' && scope !== null && 'registration' in scope && 'clients' in scope;

const scope: unknown = globalThis;
if (isWorker(scope)) showNotices(scope);
