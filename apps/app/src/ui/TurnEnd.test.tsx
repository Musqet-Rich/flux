// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { made } from '../../test/hand-line.ts';
import { idOf, madeState } from '../../test/made-row.ts';
import { openChat } from '../../test/open-chat.ts';

const session = idOf('one');
const turn = { id: 't2', openedBy: 'message' } as const;

const textOf = ({ page }: OpenPage, where: string): string =>
  page.querySelector(where)?.textContent ?? '';

// What stands in the chat, from the top.
const order = ({ page }: OpenPage): string[] =>
  [...page.querySelectorAll('.ag, .act, .live, .item .fact')].map((one) =>
    one.textContent.replace(/^Agent:\s*/u, '').trim(),
  );

test.each([
  ['stopped', 'Stopped'],
  ['cut', 'Cut off'],
  ['finished', 'Finished'],
] as const)('a turn that was %s is called that in all places', (how, word) => {
  const one = openChat({ state: madeState({ turn: { ...turn, how } }) });
  expect(textOf(one, '.row .s')).toBe(word);
  expect(textOf(one, 'main .chip')).toMatch(new RegExp(`^${word} `, 'u'));
  expect(textOf(one, '.fin span')).toBe(`${word}. Nothing more to do here?`);
});

test('a stopped one with a message held is not asked whether there is nothing more to do', () => {
  const message = { text: 'Use white.' };
  const held = { id: 'q1', from: 'operator', mode: 'queue', status: 'held', turn: null, message };
  const state = madeState({ turn: { ...turn, how: 'stopped' } });
  expect(textOf(openChat({ state }, [], [held]), '.fin span')).toBe('Stopped.');
});

test('the tools of a turn stay below its text, while it is written, after it and at the end', () => {
  const one = openChat({ state: madeState({ run: 'working', doing: 'turn', turn }) });
  const { line } = one.seam;
  const says = (seq: number, kind: string, body: object): void => {
    one.box(() => {
      line.entries(made({ seq, kind, body }));
    });
  };
  const tools = 'Latest tools of this turn';
  one.box(() => {
    line.live('tool', {
      session,
      turn: 't2',
      id: 'c1',
      name: 'Read',
      title: 'a.ts',
      state: 'done',
    });
    line.live('stream', { session, turn: 't2', at: 0, text: 'It is done' });
  });
  expect(order(one)).toEqual(['It is done', tools, 'Writing']);
  says(100, 'msg.agent', { turn: 't2', text: 'It is done' });
  expect(order(one)).toEqual(['It is done', tools, 'Working']);
  says(101, 'turn.ended', { turn: 't2', how: 'finished', read: [], tools: 1 });
  expect(order(one).slice(0, 2)).toEqual(['It is done', 'This turn used 1 tool']);
});

test('the message box does not say the title again', () => {
  const one = openChat({ title: 'Write a short poem about the' });
  expect(one.page.querySelector('textarea')?.placeholder).toBe('Message');
});

test('opened in the middle of a turn, it does not count tools that it has not heard of', () => {
  const one = openChat({ state: madeState({ run: 'working', doing: 'turn', turn }) });
  // All that a box sends then is what runs, here the third.
  const tool = { session, turn: 't2', id: 'c3', name: 'Read', title: 'c.ts', state: 'running' };
  one.box(() => {
    one.seam.line.live('tool', tool);
  });
  expect(textOf(one, '.act')).not.toMatch(/\d/u);
  one.box(() => {
    one.page.querySelector<HTMLElement>('.act > button')?.click();
  });
  expect(textOf(one, '.steps')).toBe('Read c.ts running');
  expect(one.page.querySelectorAll('.steps .dot.run[aria-hidden="true"]')).toHaveLength(1);
  one.box(() => {
    const body = { turn: 't2', how: 'finished', read: [], tools: 3 };
    one.seam.line.entries(made({ seq: 100, kind: 'turn.ended', body }));
  });
  expect(textOf(one, '.act > button')).toBe('This turn used 3 tools');
});
