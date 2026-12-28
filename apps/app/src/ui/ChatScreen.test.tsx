// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { made } from '../../test/hand-line.ts';
import { idOf, madeRow, madeState } from '../../test/made-row.ts';

const open = idOf('one');

const chat = (
  row: Partial<SessionRow>,
  entries: [string, object][] = [],
  queue: object[] = [],
): OpenPage => {
  const one = openPage([madeRow('one', row), madeRow('two')], { open });
  one.box(() => {
    one.seam.line.page(
      entries.map(([kind, body], at) => made({ seq: at + 1, kind, body })),
      99,
      false,
      queue.map((body, at) => made({ seq: at + 50, kind: 'queue', body })),
    );
  });
  return one;
};

const commands = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('command.send').map(({ params }) => params);

test('Stop names the turn that runs, once', () => {
  const turn = { id: 't2', openedBy: 'message' } as const;
  const one = chat({ state: madeState({ run: 'working', doing: 'turn', turn }) });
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
  expect(one.page.textContent).toContain('The rest could not be loaded (away).');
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
  // On a phone that shows the list.
  const phone = openPage([madeRow('one', row)], { open, isPhone: true });
  expect(phone.seam.line.asked('value.set')).toEqual([]);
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
