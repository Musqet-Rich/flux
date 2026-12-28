import type { SessionView } from '../connection/live-session.ts';
import { reasonOf } from './reason-of.ts';

// What there is to say of how the messages were loaded, if anything. A line that broke is said at
// the top of the page.
export const viewText = ({
  state,
  code,
  entries,
}: Pick<SessionView, 'state' | 'code' | 'entries'>): string | undefined => {
  if (state === 'loading') return 'Loading the messages.';
  if (state !== 'failed') return undefined;
  const again = code === 'closed' ? '' : ' Flux asks again by itself.';
  const what =
    entries.length === 0
      ? 'The messages could not be loaded'
      : 'Newer messages could not be loaded';
  return `${what}: ${reasonOf(code)}.${again}`;
};
