// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { made } from '../../test/hand-line.ts';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { openChat as chat } from '../../test/open-chat.ts';
import { madeValue } from '../../test/made-value.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const open = idOf('one');

const commands = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('command.send').map(({ params }) => params);

test('Stop names the turn that runs, once', () => {
  const turn = { id: 't2', openedBy: 'message' } as const;
  const one = chat({ state: madeState({ run: 'working', doing: 'turn', turn }) });
  // What it does is told by the turn, as the words beside it change with each tool.
  expect(one.button('Stop').dataset['press']).toBe('t2');
  one.click('Stop');
  one.click('Stop');
  expect(commands(one)).toMatchObject([{ name: 'session.stop', to: open, args: { turn: 't2' } }]);
});

test('an answer to choose from is sent as it stands', () => {
  const one = chat({}, [['choices', { turn: 't1', options: ['Now', 'Later'] }]]);
  one.click('Later');
  expect(commands(one)).toMatchObject([
    { name: 'session.send', args: { message: { text: 'Later' } } },
  ]);
  expect(() => one.button('Now')).toThrow('no button');
});

test('a message that waits can be sent now or removed, once', () => {
  const item = { from: 'operator', mode: 'queue', status: 'waiting', message: { text: 'x' } };
  const one = chat({}, [], [{ id: 'm1', ...item }]);
  one.click('Send now');
  expect(commands(one)).toMatchObject([{ name: 'queue.now', args: { message: 'm1' } }]);
  expect(() => one.button('Remove')).toThrow('no button');
  const other = chat({}, [], [{ id: 'm1', ...item }]);
  other.click('Remove');
  expect(commands(other)).toMatchObject([{ name: 'queue.remove', args: { message: 'm1' } }]);
});

test('one on its way can be withdrawn, and one that was refused edited or dismissed', () => {
  const one = chat({});
  const write = (text: string): void => {
    one.box(() => {
      one.parts.actions.send(open, text, 'steer');
    });
  };
  const refuse = (): void => {
    one.box(() => {
      one.seam.line.refuse(one.seam.line.last('command.send'), 'not_allowed');
    });
  };
  write('First');
  one.click('Withdraw');
  expect(commands(one)).toMatchObject([{ name: 'session.send' }, { name: 'cancel' }]);

  const field = (): string | undefined => one.page.querySelector('textarea')?.value;
  write('Second');
  refuse();
  one.click('Edit and send again');
  expect(field()).toBe('Second');
  write('Third');
  refuse();
  one.click('Dismiss');
  expect(one.page.textContent).not.toContain('Third');
  expect(field()).toBe('Second');
});

test('one that was refused is above the list once another session is open', () => {
  const one = chat({});
  one.box(() => {
    one.parts.actions.send(open, 'Hello', 'steer');
    one.seam.line.refuse(one.seam.line.last('command.send'), 'not_allowed');
    one.parts.navigation.open(idOf('two'));
  });
  const lost = (): string | null | undefined => one.page.querySelector('.lost')?.textContent;
  expect(lost()).toContain('oneHelloNot sent: it is not allowed.');
  one.click('Dismiss');
  expect(lost()).toBeUndefined();
});

test('a session that is over is settled from its chat, and its row goes there', async () => {
  const one = chat({});
  one.click('Settle');
  const { params } = one.seam.line.last('value.set');
  expect(params).toMatchObject({ session: open, body: { value: { place: 'settled' } } });
  one.box(() => {
    one.seam.line.live('session', madeRow('one', { place: { place: 'settled', turn: 'turn-1' } }));
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 3 });
  });
  await one.settled();
  expect(one.page.querySelector('section:last-of-type')?.textContent).toContain('Settled 1');
  expect(one.button('Bring back')).toBeDefined();
  expect(one.page.querySelector('.toasts')?.textContent).toContain('Undo');
});

test('all of a long text comes when it is asked for, also after that has failed', async () => {
  const one = chat({}, [['msg.agent', { turn: 't1', text: 'start', whole: 'w1' }]]);
  one.click('Show all of it');
  expect(one.button('Loading').getAttribute('aria-disabled')).toBe('true');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('detail.get'), 'away');
  });
  await one.settled();
  expect(one.page.textContent).toContain(
    'The rest could not be loaded: its box could not be reached.',
  );
  one.click('Show all of it');
  one.box(() => {
    const data = btoa('start and the rest').replaceAll('=', '');
    one.seam.line.answer(one.seam.line.last('detail.get'), { data, size: 18 });
  });
  await one.settled();
  expect(one.page.textContent).toContain('start and the rest');
  expect(one.page.textContent).not.toContain('Show all of it');
});

test('a result that is on screen is said to be seen, once, and one that is not is not', () => {
  const turn = { id: 't5', openedBy: 'message', ended: 5 } as const;
  const row = { state: madeState({ turn }), stamps: { seen: 7 } };
  const one = chat(row);
  const seen = one.seam.line.asked('value.set').map(({ params }) => params);
  expect(seen).toMatchObject([{ session: open, body: { name: 'seen', value: 't5' }, stamp: 7 }]);
});

test.each([
  ['on a phone that shows the list', { open, isPhone: true }],
  ['in a tab that is hidden', { open, isVisible: false }],
])('a result is not said to be seen %s', (_name, options) => {
  const turn = { id: 't5', openedBy: 'message', ended: 5 } as const;
  const one = openPage([madeRow('one', { state: madeState({ turn }) })], options);
  one.box(() => {
    // Beside a list there is no way back, and it changes nothing.
    one.parts.navigation.back();
    one.seam.line.page([], 9);
  });
  expect(one.parts.chat.now()?.view.state).toBe('ready');
  expect(one.seam.line.asked('value.set')).toEqual([]);
});

test('another session is opened at its end, wherever the last one was left', () => {
  const one = chat({});
  const messages = (): HTMLElement | null => one.page.querySelector('.msgs');
  messages()?.scrollTo({ top: -300 });
  expect(messages()?.scrollTop).toBe(-300);
  one.box(() => {
    one.parts.navigation.open(idOf('two'));
  });
  expect(messages()?.scrollTop).toBe(0);
});

test('sending goes to the end, wherever the operator was', () => {
  const one = chat({}, [['choices', { turn: 't1', options: ['Yes'] }]]);
  const messages = one.page.querySelector('.msgs');
  messages?.scrollTo({ top: -300 });
  one.click('Yes');
  expect(messages?.scrollTop).toBe(0);
});

test('older messages that did not come are asked for again by the button only', () => {
  const one = openPage([madeRow('one')], { open });
  one.box(() => {
    one.seam.line.page([made({ seq: 60 })], 99, true);
  });
  const { line } = one.seam;
  const up = (top: number): number => {
    one.box(() => {
      const messages = one.page.querySelector('.msgs');
      messages?.scrollTo({ top });
      messages?.dispatchEvent(new Event('scroll'));
    });
    return line.asked('session.page').length;
  };
  expect(up(-300)).toBe(2);
  one.box(() => {
    line.refuse(line.last('session.page'), 'failed');
  });
  expect(one.page.textContent).toContain('Older messages could not be loaded.');
  expect(up(-310)).toBe(2);
  one.click('Try again');
  expect(line.asked('session.page')).toHaveLength(3);
});

test('all of a text is asked for once, and of the box of its session', () => {
  const one = chat({}, [['msg.agent', { turn: 't1', text: 'start', whole: 'w1' }]]);
  one.click('Show all of it');
  one.click('Loading');
  expect(one.seam.line.asked('detail.get')).toMatchObject([{ to: open, params: { id: 'w1' } }]);
});

test('a send does what the setting says', () => {
  const one = openPage([madeRow('one')], { open, lastMode: 'queue' });
  one.box(() => {
    one.seam.line.page(
      [made({ seq: 1, kind: 'choices', body: { turn: 't1', options: ['Yes'] } })],
      9,
    );
  });
  // The settings are there, and hold none for this, so it is the default.
  one.click('Yes');
  expect(commands(one)).toMatchObject([{ args: { mode: 'steer' } }]);
  one.box(() => {
    one.seam.line.entries(madeValue(30, 'setting', { name: 'send', value: 'queue' }));
    one.parts.drafts.of(open).set('x');
  });
  one.click('Send');
  expect(commands(one)[1]).toMatchObject({ args: { mode: 'queue' } });
});

test('End goes to the newest message', () => {
  const one = chat({});
  const box = one.page.querySelector('.msgs') as HTMLElement;
  box.scrollTop = 300;
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
  expect(box.scrollTop).toBe(0);
});
