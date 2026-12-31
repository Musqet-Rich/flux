import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { versionOrder } from './version-order.ts';

export interface ServedParts {
  // The version of the app that is open.
  own: string;
  // Asks which one is served now. It never fails, and gives nothing if that cannot be known.
  ask: () => Promise<string | undefined>;
  connection: Watched<{ state: string }>;
  isVisible: Watched<boolean>;
}

const often = 60_000;
const nothing: string | undefined = undefined;

// The version of the app that is served, if it is newer than the one that is open. Asked whenever a box is
// reached, as a relay that was put in place of another breaks each line, and when somebody comes back to the
// page.
export const servedVersion = ({
  own,
  ask,
  connection,
  isVisible,
}: ServedParts): Watched<string | undefined> => {
  const newer = watched<string | undefined>(nothing);
  let asked = Number.NEGATIVE_INFINITY;
  const look = async (): Promise<void> => {
    asked = Date.now();
    const served = await ask();
    if (served === undefined) return;
    const next = versionOrder.isNewer(served, own) ? served : undefined;
    if (next !== newer.now()) newer.set(next);
  };
  let before = connection.now().state;
  const reached = (): void => {
    const { state } = connection.now();
    const isNews = state !== before;
    before = state;
    if (isNews && (state === 'ready' || state === 'refused')) void look();
  };
  connection.watch(reached);
  isVisible.watch(() => {
    if (isVisible.now() && Date.now() - asked >= often) void look();
  });
  if (before === 'ready') void look();
  return newer;
};
