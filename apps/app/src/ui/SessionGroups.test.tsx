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

test('a title counts those that belong there, not the open one that is held there', () => {
  const rows = [madeRow('open', { state: madeState({ run: 'working' }) }), madeRow('done')];
  expect(drawn(rows, 'needs_you')).toMatch(/Needs you <span>1<.*>open<.*Working <span>1</su);
});

test('an empty "Needs you" that counts the open one does not say that nothing needs you', () => {
  const page = drawn([madeRow('open')], 'working');
  expect(page).toMatch(
    /Needs you <span>1<.*It is the open session, below\..*Working <span>0<.*>open</su,
  );
  expect(page).not.toContain('Nothing needs you');
});
