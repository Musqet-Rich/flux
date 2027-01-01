import { expect, test } from 'vitest';

import { isAgentCommand } from './is-agent-command.ts';

test.each(['/compact', '  /review now', '/plugin:one\nmore', '/a-b_c'])('a command: %j', (text) => {
  expect(isAgentCommand(text)).toBe(true);
});

test.each(['', '/', 'Do /compact', '/tmp/one is wrong', '/what?', '> /compact'])(
  'no command: %j',
  (text) => {
    expect(isAgentCommand(text)).toBe(false);
  },
);
