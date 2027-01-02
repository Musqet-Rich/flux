// The chat with a turn that used tools, opened by hand, and what its box says of them. Not a test itself.
import { act } from 'react';

import type { OpenPage } from './OpenPage.tsx';
import { until } from './hand-files.ts';
import { openChat } from './open-chat.ts';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

const dataOf = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (one) => String.fromCodePoint(one)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

const tool = (id: string, more: object = {}): object => ({
  id,
  name: 'Bash',
  title: `run ${id}`,
  state: 'done',
  ...more,
});

const turnOf = (tools: number | null, more: object = {}): [string, object] => [
  'turn.ended',
  { turn: 't1', how: 'finished', read: [], tools, ...more },
];

interface Piece {
  from?: number;
  to?: number;
  given?: number | undefined;
}

// Answers the newest question for a detail with this text, or with what stands there from byte to byte.
const answer = async (
  { box, seam: { line }, settled }: OpenPage,
  text: string,
  { from = 0, to, given }: Piece = {},
): Promise<void> => {
  const bytes = bytesOf(text);
  const data = dataOf(bytes.subarray(from, to));
  box(() => {
    line.answer(line.last('detail.get'), { data, size: bytes.length, given });
  });
  await settled();
};

const list = (one: OpenPage, tools: readonly object[]): Promise<void> =>
  answer(one, JSON.stringify(tools));

const rows = ({ page }: OpenPage): HTMLElement[] => [
  ...page.querySelectorAll<HTMLElement>('.steps li'),
];

const press = (one: HTMLElement | null | undefined): void => {
  act(() => {
    one?.click();
  });
};

// Opens the line of the turn, and gives it these tools.
const opened = async (tools: readonly object[], count = tools.length): Promise<OpenPage> => {
  const one = openChat({}, [turnOf(count)]);
  press(one.page.querySelector<HTMLElement>('.item .act > button'));
  await list(one, tools);
  await until(() => {
    if (rows(one).length === 0) throw new Error('there are no rows yet');
  });
  return one;
};

// The texts of the opened tool, each below its heading.
const shown = ({ page }: OpenPage): string[] =>
  [...page.querySelectorAll('.did .lines')].map(
    (one) => `${one.getAttribute('aria-label') ?? ''}: ${one.textContent}`,
  );

export const openTools = { tool, turnOf, answer, list, rows, press, opened, shown };
