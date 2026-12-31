import type { BoxUpdate } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

type Store = Pick<LogStore, 'append' | 'values'>;

const nothing = { version: null, passedOver: null, sessions: null, until: null, why: null };

const last = (store: Pick<LogStore, 'values'>, box: string): BoxUpdate | undefined =>
  store.values('box.update').find(({ log }) => ids.boxOf(log) === box)?.body;

// How the update of this box goes, as the apps have it. A handful of entries for each update. When it last
// looked stays until the next look.
const write = (store: Store, value: BoxUpdate): void => {
  store.append([{ kind: 'box.update', body: { ...nothing, ...value } }]);
};

export const saidUpdate = { last, write };
