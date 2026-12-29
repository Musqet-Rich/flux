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

test('the tools of a turn stay below its text, while it is written, after it and at the end', () => {
  const one = openChat({ state: madeState({ run: 'working', doing: 'turn', turn }) });
  const { line } = one.seam;
  const says = (seq: number, kind: string, body: object): void => {
    one.box(() => {
      line.entries(made({ seq, kind, body }));
    });
  };
  const tools = 'This turn has used 1 tool so far';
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
  expect(order(one)).toEqual(['It is done', tools, 'WritingStop']);
  says(100, 'msg.agent', { turn: 't2', text: 'It is done' });
  expect(order(one)).toEqual(['It is done', tools, 'WorkingStop']);
  says(101, 'turn.ended', { turn: 't2', how: 'finished', read: [], tools: 1 });
  expect(order(one).slice(0, 2)).toEqual(['It is done', 'This turn used 1 tool']);
});

test('the message box does not say the title again', () => {
  const one = openChat({ title: 'Write a short poem about the' });
  expect(one.page.querySelector('textarea')?.placeholder).toBe('Message');
});
