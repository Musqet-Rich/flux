import { useEffect, useState } from 'react';

import { listBusy } from '../page/list-busy.ts';
import { useWatched } from './useWatched.ts';

// Whether the operator presses or types in the list, and how to say that this is over.
export const useListBusy = (): { isBusy: boolean; rest: () => void } => {
  const [busy] = useState(listBusy);
  useEffect(() => busy.follow(document), [busy]);
  return { isBusy: useWatched(busy.isBusy), rest: busy.rest };
};
