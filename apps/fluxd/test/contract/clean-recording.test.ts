import { expect, test } from 'vitest';

import { cleanRecording } from './clean-recording.ts';

const place = { folder: '/private/tmp/some.where', never: ['somebody'] };

test('what is of the place is taken out, and all else stays', () => {
  const line = {
    type: 'system',
    cwd: '/private/tmp/some.where/work',
    memory: '/private/tmp/some.where/projects/-private-tmp-some-where-work',
    output: '/tmp/claude-501/x',
    socket: '/run/7377.sock',
    pid: 7377,
    tokens: 7377,
  };
  expect(JSON.parse(cleanRecording([{ dir: 'out', line }], place))).toEqual({
    dir: 'out',
    line: {
      type: 'system',
      cwd: '/made-up/work',
      memory: '/made-up/projects/-made-up-work',
      output: '/tmp/claude-0/x',
      socket: '/run/0.sock',
      pid: 0,
      tokens: 7377,
    },
  });
});

test('of the long lists in the first answer the names stay', () => {
  const answer = { commands: [{ name: 'compact', description: 'long' }], models: [{ value: 'm' }] };
  const line = { type: 'control_response', response: { response: { ...answer, account: {} } } };
  expect(JSON.parse(cleanRecording([{ line }], place))).toEqual({
    line: {
      type: 'control_response',
      response: {
        response: { commands: [{ name: 'compact' }], models: [{ value: 'm' }], account: {} },
      },
    },
  });
});

test('one with a private name left in it is not kept, and the name is not said', () => {
  expect(() => cleanRecording([{ line: { text: 'by somebody' } }], place)).toThrow(
    '1 private names are left in it',
  );
});
