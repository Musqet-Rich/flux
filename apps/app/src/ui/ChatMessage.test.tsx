// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { openChat } from '../../test/open-chat.ts';

const turn = 'turn-turn-turn-turn-turn-1';
const said = (id: string, text: string): [string, object] => [
  'msg.user',
  { id, turn, from: 'operator', text, attachments: [] },
];
const [first, second] = ['message-message-message-01', 'message-message-message-02'];

test('only the message that the turn names as unsure is marked in the chat', () => {
  const { page } = openChat({}, [
    said(first, 'Delete the old rows'),
    ['turn.ended', { turn, how: 'cut', read: [], unsure: [first] }],
    said(second, 'Then write the report'),
  ]);
  const [one, two] = [...page.querySelectorAll('.me')].map(({ textContent }) => textContent);
  expect(one).toContain('This may not have been acted on.');
  expect(two).toContain('Then write the report');
  expect(two).not.toContain('acted on');
});
