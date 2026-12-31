import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../src/log/log-store.ts';
import { judgePush } from '../src/push/judge-push.ts';
import { whoseItIs } from '../src/push/whose-it-is.ts';
import { BOX } from './box-log.ts';

// Whether the phone rings for this one now, with every sort of ring switched on.
export const ringsFor = (store: LogStore, row: SessionRow, now: number): boolean =>
  typeof judgePush(row, {
    self: BOX,
    since: 0,
    whose: whoseItIs(store, row),
    setting: { 'needs-you': true, idle: true, done: true },
    now,
  }) === 'object';
