// The page with the chat of session `one` open and loaded. Not a test itself.
import type { SessionRow } from '@flux/protocol';

import type { OpenPage } from './OpenPage.tsx';
import { openPage } from './OpenPage.tsx';
import { made } from './hand-line.ts';
import { idOf, madeRow } from './made-row.ts';

export const openChat = (
  row: Partial<SessionRow>,
  entries: [string, object][] = [],
  queue: object[] = [],
): OpenPage => {
  const one = openPage([madeRow('one', row), madeRow('two')], { open: idOf('one') });
  one.box(() => {
    one.seam.line.page(
      entries.map(([kind, body], at) => made({ seq: at + 1, kind, body })),
      99,
      false,
      queue.map((body, at) => made({ seq: at + 50, kind: 'queue', body })),
    );
  });
  return one;
};
