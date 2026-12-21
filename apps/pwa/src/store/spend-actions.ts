import { ClientError } from '../client/client-error.ts';
import { boxLink } from './box-link.ts';
import type { StoreInternals } from './store-state.ts';

// The Spend page's calls (ADR 0063 § 11, protocol.md § 7 `spend.*`). They only read and keep a
// display marker: nothing here changes, stops or slows a session.

export interface SpendActions {
  // Reads `spend.read` into `state.spend`. Never surfaces an error: a daemon without the method
  // answers `not_found`, which sets `none` (no Spend page); any other failure keeps the reading
  // already shown. Calls made while one is in flight fold into a single read after it, so a burst
  // of live `rate_limit` events costs two reads, not one each.
  refreshSpend: () => Promise<void>;
  // Sets an account's stop line, a fraction of its weekly window in (0, 1], or clears it with
  // null. A marker on the page only; the failure goes to `state.error` like other actions.
  setStopLine: (key: string, stopLine: number | null) => Promise<boolean>;
}

const read = async (i: StoreInternals): Promise<void> => {
  const link = i.link;
  try {
    const spend = await boxLink.call(i, 'spend.read', {});
    if (i.link === link) i.state.spend = spend;
  } catch (error) {
    if (i.link !== link) return;
    if (error instanceof ClientError && error.code === 'not_found') i.state.spend = 'none';
  }
};

const setStopLine = async (
  i: StoreInternals,
  key: string,
  stopLine: number | null,
): Promise<void> => {
  await boxLink.call(i, 'spend.setStopLine', { key, stopLine });
  const spend = i.state.spend;
  const row = typeof spend === 'object' ? spend?.accounts.find((a) => a.key === key) : undefined;
  if (row === undefined) return;
  if (stopLine === null) Reflect.deleteProperty(row, 'stopLine');
  else row.stopLine = stopLine;
};

export const spendActions = (i: StoreInternals): SpendActions => {
  let running: Promise<void> | null = null;
  let again = false;
  // `read` never rejects, so a read asked for meanwhile always follows.
  const refresh = async (): Promise<void> => {
    if (running !== null) {
      again = true;
      return running;
    }
    running = read(i);
    await running;
    running = null;
    if (!again) return;
    again = false;
    await refresh();
  };
  return {
    refreshSpend: refresh,
    setStopLine: (key, stopLine) => boxLink.attempt(i, () => setStopLine(i, key, stopLine)),
  };
};
