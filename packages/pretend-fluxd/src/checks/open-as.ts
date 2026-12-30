import type { Requests } from '@flux/protocol';

import type { Bench } from './bench.ts';

// The order for a new session as the Director, in place of what was in force with this stamp.
export const openAs = (
  bench: Bench,
  { id, stamp }: { id: string; stamp: number | null },
): Requests['command.send']['params'] => ({
  id,
  to: bench.box,
  name: 'session.open',
  args: {
    agent: bench.agent,
    title: 'In a team',
    message: { text: 'Hello' },
    asDirector: { stamp },
  },
  needs: ['open-director'],
  until: Date.now() + 60_000,
});
