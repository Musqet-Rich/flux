import { expect, test } from 'vitest';

import { cleanPiRecording } from './clean-pi-recording.ts';

const lines = (...rows: readonly object[]): string =>
  rows.map((row) => `${JSON.stringify(row)}\n`).join('');
const error = (at: string): string =>
  lines({ dir: 'out', line: { error: `See:\n  ${at}/node_modules/@earendil-works/a.md` } });
const place = { folder: '/tmp/x', never: ['somebody', ''] };

test('the place, the words of Pi to its model and all that is said twice are taken out', () => {
  const update = { type: 'text_delta', delta: 'a', partial: { long: true } };
  const made = lines(
    { dir: 'in', line: { type: 'prompt', message: 'see /tmp/x/work' } },
    { dir: 'out', line: { type: 'message_end', message: { role: 'system', content: 'long' } } },
    { dir: 'out', line: { type: 'message_update', assistantMessageEvent: update } },
    { dir: 'out', line: { type: 'agent_end', messages: [1, 2] } },
  );
  expect(cleanPiRecording(made, place)).toBe(
    lines(
      { dir: 'in', line: { type: 'prompt', message: 'see /made-up/work' } },
      {
        dir: 'out',
        line: {
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', delta: 'a' },
        },
      },
      { dir: 'out', line: { type: 'agent_end', messages: [] } },
    ),
  );
});

test('of a history only whose it is and what was read stays', () => {
  const session = { type: 'session', cwd: '/tmp/x' };
  const user = { type: 'message', message: { role: 'user' } };
  const answer = { type: 'message', message: { role: 'assistant' } };
  expect(cleanPiRecording(lines(session, { type: 'model_change' }, user, answer), place)).toBe(
    lines({ ...session, cwd: '/made-up' }, user),
  );
});

test('where Pi is installed is taken out', () => {
  expect(cleanPiRecording(error('/opt/some/1.2.3/lib') + error('/made-up'), place)).toBe(
    error('/made-up') + error('/made-up'),
  );
});

test('one with a private name in it is not kept', () => {
  expect(() => cleanPiRecording(lines({ dir: 'in', line: { by: 'somebody' } }), place)).toThrow(
    '1 private names are left in it',
  );
});
