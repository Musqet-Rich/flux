import { expect, test } from 'vitest';

import { AgentGoneError } from '../agent-gone-error.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import { type ControlRequests, controlRequests } from './control-requests.ts';
import { record } from '../record.ts';

const asking = (): ControlRequests & { readonly ids: readonly unknown[] } => {
  const ids: unknown[] = [];
  const control = controlRequests((message) => {
    ids.push(record(message)['request_id']);
  });
  return { ...control, ids };
};
const answer = (id: unknown, more: object = {}): Readonly<Record<string, unknown>> => ({
  response: { subtype: 'success', request_id: id, response: {}, ...more },
});

test('what Claude refuses is an error, not an answer', async () => {
  const { ask, answered, ids } = asking();
  const asked = ask({ subtype: 'set_model' }, () => 'done');
  answered(answer(ids[0], { subtype: 'error', error: 'no such model' }));
  await expect(asked).rejects.toThrow(AgentRefusedError);
});

test('an answer is read once, and by the one who asked', async () => {
  const { ask, answered, ids } = asking();
  const read: string[] = [];
  const first = ask({ subtype: 'one' }, () => read.push('one'));
  const second = ask({ subtype: 'two' }, () => read.push('two'));
  answered(answer(ids[1]));
  answered(answer(ids[1]));
  answered(answer(ids[0]));
  await Promise.all([first, second]);
  expect(read).toEqual(['two', 'one']);
});

test('an answer that comes after the end is not read', async () => {
  const { ask, answered, fail, ids } = asking();
  const read: string[] = [];
  const asked = ask({ subtype: 'one' }, () => read.push('one'));
  fail();
  answered(answer(ids[0]));
  await expect(asked).rejects.toThrow(AgentGoneError);
  expect(read).toEqual([]);
});
