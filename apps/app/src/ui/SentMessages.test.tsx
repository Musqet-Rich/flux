// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { made, result } from '../../test/hand-line.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import { openChat as chat } from '../../test/open-chat.ts';

const open = idOf('one');

test('answers are offered only while the chat is up to date, and a tapped one stays in sight', () => {
  const one = chat({}, [['choices', { turn: 't1', options: ['Yes', 'No'] }]]);
  one.click('Yes');
  const { id } = one.seam.line.last('command.send').params as { id: string };
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(one.page.querySelector('.choices')).toBeNull();
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
    one.seam.line.entries(result(20, { id, state: 'done', code: null }));
  });
  expect(one.page.querySelector('.choices')).toBeNull();
  expect(one.page.querySelector('.waits')?.textContent).toBe('YesSent');
  one.box(() => {
    const body = { id, from: 'operator', turn: 't2', text: 'Yes' };
    one.seam.line.page([made({ seq: 10, kind: 'msg.user', body })], 20);
  });
  expect(one.page.querySelector('.waits')).toBeNull();
  expect(one.page.querySelector('.me')?.textContent).toContain('Yes');
  expect(one.page.querySelector('.choices')).toBeNull();
});

test('a message that was withdrawn too late says so', () => {
  const one = chat({});
  one.box(() => {
    one.parts.actions.send(open, 'Take back', 'steer');
  });
  one.click('Withdraw');
  const [send, cancel] = one.seam.line
    .asked('command.send')
    .map(({ params }) => (params as { id: string }).id);
  one.box(() => {
    const body = { id: send, from: 'operator', turn: 't2', text: 'Take back' };
    const answer = { inTime: false };
    one.seam.line.entries(
      made({ seq: 10, kind: 'msg.user', body }),
      result(11, { id: send, state: 'done', code: null }),
      result(12, { id: cancel, state: 'done', code: null, answer }),
    );
  });
  expect(one.page.querySelector('.item')?.textContent).toBe(
    'You:Take backGiven to the agentIt was too late to withdraw this.',
  );
});

test('the whole text of a lost message can be read above the list', () => {
  const one = chat({});
  const text = 'A message with more in it\nthan fits in a line';
  one.box(() => {
    one.parts.actions.send(open, text, 'steer');
    one.seam.line.refuse(one.seam.line.last('command.send'), 'failed');
    one.seam.line.live('session', madeRow('one', { deleted: 5 }));
  });
  const shown = (): string | undefined => one.page.querySelector('.lost p')?.className;
  expect(one.page.querySelector('.lost')?.textContent).toContain(text);
  expect(shown()).toBe('small ell');
  one.click('Show all of it');
  expect(shown()).toBe('small words');
  expect(one.button('Show less').getAttribute('aria-expanded')).toBe('true');
});

test('a queued message that could not be withdrawn in time says so', () => {
  const one = chat({});
  one.box(() => {
    one.parts.actions.send(open, 'Take back', 'queue');
  });
  one.click('Withdraw');
  const [send, cancel] = one.seam.line
    .asked('command.send')
    .map(({ params }) => (params as { id: string }).id);
  const item = { from: 'operator', mode: 'queue', status: 'waiting', message: { text: 'x' } };
  one.box(() => {
    one.seam.line.entries(
      made({ seq: 101, kind: 'queue', body: { id: send, ...item } }),
      result(102, { id: cancel, state: 'done', code: null, answer: { inTime: false } }),
    );
    one.seam.line.live('queue', { session: open, ids: [send] });
  });
  expect(one.page.querySelector('.queue')?.textContent).toContain(
    'It was too late to withdraw this. Queued. Waits for its turn.',
  );
});

test('no answers are offered while the newest messages may be missing', () => {
  const one = chat({}, [['choices', { turn: 't1', options: ['Yes', 'No'] }]]);
  expect(one.page.querySelector('.choices')).not.toBeNull();
  one.box(() => {
    one.seam.line.events.closed();
    one.parts.connection.tryNow();
    one.seam.line.hello();
  });
  expect(one.page.querySelector('.choices')).toBeNull();
});
