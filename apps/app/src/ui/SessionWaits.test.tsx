// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { idOf, madeState } from '../../test/made-row.ts';
import { openChat } from '../../test/open-chat.ts';

test('the chat says what its session waits for, and has the box look again', () => {
  const state = madeState({ run: 'waiting_for_account', why: 'no_account' });
  const one = openChat({ state });
  const section = one.page.querySelector('section.why');
  expect(section?.textContent).toContain('Claude Code is not signed in');
  expect(section?.querySelector('code')?.textContent).toBe('claude auth login');
  one.click('Look again');
  expect(one.seam.line.last('command.send').params).toMatchObject({
    name: 'session.continue',
    to: idOf('one'),
  });
});

test('without a Claude Code there is nothing to look at again', () => {
  const one = openChat({ state: madeState({ run: 'needs_you', why: 'no_agent' }) });
  expect(one.page.querySelector('section.why')?.textContent).toContain('Install it there');
  expect(() => one.button('Look again')).toThrow('there is no button');
});
