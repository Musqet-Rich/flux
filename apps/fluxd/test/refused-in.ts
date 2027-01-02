import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';

// The commands that came to nothing: such a Stop stops nobody.
export const refusedIn = (entries: readonly KnownEntry[]): ReadonlySet<string> =>
  new Set(
    ofKind(entries, 'command.result').flatMap(({ body }) =>
      body.state === 'refused' ? [body.id] : [],
    ),
  );
