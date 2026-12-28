import { expect, test } from 'vitest';

import { undocumented } from './undocumented.ts';

// Written out, as Claude takes a request it does not understand for another one without a word.
test('the requests have the form Claude was seen to understand', () => {
  const { requests } = undocumented;
  expect(requests.usage()).toEqual({ subtype: 'get_usage', skip_behaviors: true });
  expect(requests.contextSize()).toEqual({ subtype: 'get_context_usage', detail: 'summary' });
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
