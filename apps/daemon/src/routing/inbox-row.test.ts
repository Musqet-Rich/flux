import { expect, test } from 'vitest';

import { inboxRow } from './inbox-row.ts';

test('a row with a state or ids this build does not know still reads', () => {
  const row = {
    id: 'e1',
    manager: 'm',
    child: 'c',
    kind: 'done',
    state: 'later',
    waking: 1,
    text: 'x',
    history: '',
    supersedes: '{}',
    reply_seq: null,
    ask_id: null,
    operator: null,
    operator_pushed: null,
    stuck_exempt: 1,
    wake_seq: null,
    failures: 2,
    arrived_at: 't',
    created_at: 't',
    updated_at: 't',
  };
  expect(inboxRow(row)).toMatchObject({
    state: 'queued',
    supersedes: [],
    waking: true,
    stuckExempt: true,
    operatorPushed: false,
    failures: 2,
  });
});
