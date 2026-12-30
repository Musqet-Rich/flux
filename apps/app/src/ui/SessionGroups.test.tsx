import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { inbox } from '../list/inbox.ts';
import { SessionGroups } from './SessionGroups.tsx';

test('a title counts those that belong there, not the open one that is held there', () => {
  const rows = [madeRow('open', { state: madeState({ run: 'working' }) }), madeRow('done')];
  const hold = { session: idOf('open'), standing: 'needs_you', since: noon } as const;
  const groups = inbox(rows, { now: noon, settleAfter: 3, leads: new Set(), hold });
  const actions = {
    open: vi.fn<() => void>(),
    menu: vi.fn<() => void>(),
    move: vi.fn<() => void>(),
  };
  const page = renderToStaticMarkup(
    <SessionGroups
      inbox={groups}
      now={noon}
      current={idOf('open')}
      director={undefined}
      actions={actions}
      deleted={[]}
      restore={vi.fn<() => void>()}
    />,
  );
  expect(page).toMatch(/Needs you <span>1<.*>open<.*Working <span>1</su);
});
