import type { RpcMethods } from '@flux/protocol';

import { manual } from './manual.ts';

// `manual.read` (protocol.md § 7, ADR 0063 § 10): the manual this daemon ships, the same text
// manual-file.ts writes to `<data dir>/manual.md`, for the PWA's Help page. Read from the bundle
// rather than the file, so a failed write at start never leaves the page without it.

export type ManualHandlers = Pick<
  { [M in keyof RpcMethods]: () => Promise<RpcMethods[M]['result']> },
  'manual.read'
>;

export const createManualHandlers = (text: string = manual): ManualHandlers => ({
  'manual.read': () => Promise.resolve({ markdown: text }),
});
