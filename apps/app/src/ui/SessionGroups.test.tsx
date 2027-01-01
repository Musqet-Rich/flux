import type { SessionRow } from '@flux/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { listActions } from '../../test/list-actions.ts';
import { inbox } from '../list/inbox.ts';
import type { Standing } from '../list/standing.ts';
import { SessionGroups } from './SessionGroups.tsx';

const drawn = (rows: readonly SessionRow[], held: Standing): string => {
  const hold = { session: idOf('open'), standing: held, since: noon };
  const groups = inbox(rows, { now: noon, settleAfter: 3, leads: new Set(), hold });
  const actions = listActions();
  return renderToStaticMarkup(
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
};

test('a title counts the rows below it, also while the open one still waits to move', () => {
  const rows = [madeRow('open'), madeRow('busy', { state: madeState({ run: 'working' }) })];
  const page = drawn(rows, 'working');
  expect(page).toMatch(/Needs you <span>0<.*comes here in a moment\..*Working <span>2<.*>open</su);
  expect(page).not.toContain('Nothing needs you');
});
