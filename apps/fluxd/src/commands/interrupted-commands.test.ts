import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import type { LogStore } from '../log/log-store.ts';
import { interruptedCommands } from './interrupted-commands.ts';

const OTHER = 'other-box'.padEnd(22, '_');

test('what another box has started is its own to answer', () => {
  const results = new Map([
    ['ours', [{ log: BOX }]],
    ['theirs', [{ log: OTHER }]],
    ['new', []],
  ]);
  const log = {
    openCommands: () => ['ours', 'theirs', 'new'].map((id) => ({ log: APP, body: { id } })),
    results: (id: string) => results.get(id),
  } as unknown as LogStore;
  expect(interruptedCommands({ box: BOX, log })).toEqual([
    { kind: 'command.result', body: { id: 'ours', state: 'failed', code: 'interrupted' } },
  ]);
});
