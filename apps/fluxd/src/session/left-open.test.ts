import { expect, test } from 'vitest';

import { leftOpen } from './left-open.ts';
import type { SessionLog } from './session-log.ts';

test('only as much of the chat is read as is needed, however long it is', () => {
  let count = 0;
  const log = {
    state: () => ({ doing: 'none' }),
    given: () => [],
    *chat(): Generator {
      while (count < 1000) {
        count += 1;
        yield { kind: 'turn.ended', body: { read: [`message ${count}`] } };
        yield { kind: 'msg.user', body: { id: `message ${count}`, text: 'hello' } };
      }
    },
  };
  const left = leftOpen(log as unknown as SessionLog);
  expect(left).toEqual({ turn: undefined, said: '', given: [], hasHistory: true });
  expect(count).toBe(1);
});
