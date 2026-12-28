import { useSyncExternalStore } from 'react';

import type { Watched } from '../connection/watched.ts';

// What a `Watched` holds, kept up to date. The only way a component listens to one.
export const useWatched = <T>({ now, watch }: Watched<T>): T =>
  useSyncExternalStore(watch, now, now);
