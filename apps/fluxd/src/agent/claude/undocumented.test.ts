import { expect, test } from 'vitest';

import { undocumented } from './undocumented.ts';

// Written out, as Claude takes a request it does not understand for another one without a word.
test('the requests have the form Claude was seen to understand', () => {
  const { requests } = undocumented;
  expect(requests.usage()).toEqual({ subtype: 'get_usage', skip_behaviors: true });
  expect(requests.contextSize()).toEqual({ subtype: 'get_context_usage', detail: 'summary' });
});

test('hooks are named in the first request, and only if there are any', () => {
  const { requests } = undocumented;
  expect(requests.initialize()).toEqual({ subtype: 'initialize' });
  expect(requests.initialize([])).toEqual({ subtype: 'initialize' });
  expect(requests.initialize(['SessionStart'])).toEqual({
    subtype: 'initialize',
    hooks: { SessionStart: [{ matcher: null, hookCallbackIds: ['SessionStart'], timeout: 30 }] },
  });
});

// As recorded with `/cost` and `/compact`. Every turn in which a model was asked has one at least.
test.each([
  [{ num_turns: 0, duration_api_ms: 0 }, true],
  [{ num_turns: 1, duration_api_ms: 0 }, false],
  [{ num_turns: 0, duration_api_ms: 5 }, false],
  [{}, false],
])('whether a model was asked for an answer: %o', (result, expected) => {
  expect(undocumented.askedNoModel(result)).toBe(expected);
});

test('a message is to be read at the next step, not after the turn', () => {
  expect(undocumented.userMessage('a', 'hello')).toEqual({
    type: 'user',
    message: { role: 'user', content: 'hello' },
    parent_tool_use_id: null,
    uuid: 'a',
    priority: 'next',
  });
});

test('a message with pictures has its text first, and each picture as the API takes it', () => {
  const bytes = Buffer.from('made up');
  const message = undocumented.userMessage('a', '/clear', [{ kind: 'png', bytes }]);
  const source = { type: 'base64', media_type: 'image/png', data: bytes.toString('base64') };
  expect(message).toMatchObject({
    message: {
      role: 'user',
      content: [
        { type: 'text', text: ' /clear' },
        { type: 'image', source },
      ],
    },
  });
});
