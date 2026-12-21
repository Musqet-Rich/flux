import { ClientError } from '../client/client-error.ts';
import { boxLink } from './box-link.ts';
import type { StoreInternals } from './store-state.ts';

// The Help page's one call (ADR 0063 § 10, protocol.md § 7 `manual.read`): the manual the open
// daemon ships, so the page always shows that daemon's own version of it and the app bundles no
// copy.

export interface ManualActions {
  // Reads `manual.read` into `state.manual`. Never surfaces an error: a daemon without the method
  // answers `not_found`, which sets `none`; any other failure keeps what is shown.
  refreshManual: () => Promise<void>;
}

const read = async (i: StoreInternals): Promise<void> => {
  const link = i.link;
  try {
    const { markdown } = await boxLink.call(i, 'manual.read', {});
    if (i.link === link) i.state.manual = { markdown };
  } catch (error) {
    if (i.link !== link) return;
    if (error instanceof ClientError && error.code === 'not_found') i.state.manual = 'none';
  }
};

export const manualActions = (i: StoreInternals): ManualActions => ({
  refreshManual: () => read(i),
});
