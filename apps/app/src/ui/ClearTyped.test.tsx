// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { chooseFiles, textFile } from '../../test/hand-files.ts';
import { idOf, madeState } from '../../test/made-row.ts';
import { openChat } from '../../test/open-chat.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const session = idOf('one');
const sent = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('command.send').map(({ params }) => params);
const send = (one: OpenPage, text: string): void => {
  act(() => {
    one.parts.drafts.of(session).set(text);
  });
  one.click('Send');
};
const field = ({ page }: OpenPage): string | undefined => page.querySelector('textarea')?.value;

test.each(['/clear', ' /clear\n'])('%j is the button, with its question first', (text) => {
  const one = openChat({});
  send(one, text);
  expect(sent(one)).toEqual([]);
  expect(field(one)).toBe('');
  expect(one.page.textContent).toContain('Clear the context?');
  vi.advanceTimersByTime(500);
  one.click('Yes, clear it');
  expect(sent(one)).toMatchObject([{ name: 'session.clear', to: session, args: {} }]);
  expect(one.page.textContent).not.toContain('Clear the context?');
});

test('gone back from, nothing is sent and the question is gone', () => {
  const one = openChat({});
  send(one, '/clear');
  one.click('Go back');
  expect(sent(one)).toEqual([]);
  expect(one.page.textContent).not.toContain('Clear the context?');
});

test.each(['/clear the table', '/clear\nand go on', '/clearing', '/Clear', '/compact'])(
  '%j is a message like any other',
  (text) => {
    const one = openChat({});
    send(one, text);
    expect(sent(one)).toMatchObject([{ name: 'session.send', args: { message: { text } } }]);
    expect(one.page.textContent).not.toContain('Clear the context?');
  },
);

test('with a file it is a message as well', async () => {
  const one = openChat({});
  await chooseFiles(one, [textFile('a.txt')]);
  send(one, '/clear');
  expect(sent(one)).toMatchObject([{ args: { message: { text: '/clear' } } }]);
});

test('a full context can be cleared where it says so, or tried again', () => {
  const one = openChat({ state: madeState({ run: 'needs_you', why: 'context_full' }) });
  vi.advanceTimersByTime(500);
  one.click('Clear the context');
  expect(sent(one)).toEqual([]);
  vi.advanceTimersByTime(500);
  one.click('Yes, clear it');
  one.click('Try again');
  expect(sent(one)).toMatchObject([{ name: 'session.clear' }, { name: 'session.continue' }]);
});

test('compacting that waits for the turn is said in the chat, and can be taken back', () => {
  const turn = { id: 't2', openedBy: 'message' } as const;
  const afterTurn = { compact: {} };
  const one = openChat({ state: madeState({ run: 'working', doing: 'turn', turn, afterTurn }) });
  expect(one.page.textContent).toContain('Compacts its context after this turn.');
  one.click('Do not compact');
  expect(one.page.textContent).toContain('after this turn. Being sent.');
  one.click('Do not compact');
  expect(sent(one)).toMatchObject([{ name: 'session.compact', args: { wanted: false } }]);
});

test('while it is compacted it can be stopped, and is not to be settled', () => {
  const turn = { id: 't2', openedBy: 'message' } as const;
  const one = openChat({ state: madeState({ run: 'finished', doing: 'compact', turn }) });
  expect(one.page.querySelector('.fin')).toBeNull();
  one.click('Stop');
  expect(sent(one)).toMatchObject([{ name: 'session.stop', args: { turn: 't2' } }]);
});

test('a clear that is on its way is said in the chat, and what became of it', () => {
  const one = openChat({});
  send(one, '/clear');
  vi.advanceTimersByTime(500);
  one.click('Yes, clear it');
  expect(one.page.textContent).toContain('Clear the context: Being sent.');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('command.send'), 'not_possible');
  });
  expect(one.page.textContent).not.toContain('Clear the context:');
  expect(one.page.textContent).toContain('The context was not cleared');
});
