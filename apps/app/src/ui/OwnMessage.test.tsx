// @vitest-environment happy-dom
import { act } from 'react';
import { expect, onTestFinished, test, vi } from 'vitest';

import { box } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';

// All that is drawn otherwise than it was typed.
const typed =
  'Title\n---\nRun `a\nb`, see [it](https://example.invalid/) &amp; <b>\n\n- **one**\n  two\n\n```sh\nls  -l\n```\n===';
const from = (who: string, text: string, more: object = {}): [string, object] => [
  'msg.user',
  { id: 'm1', turn: 't1', from: who, text, attachments: [], ...more },
];
const waiting = (who: string, text: string): object => ({
  id: 'waits-waits-waits-waits-1',
  from: who,
  mode: 'queue',
  status: 'waiting',
  message: { text, attachments: [] },
});
const clipboard = (): string[] => {
  const held: string[] = [];
  Reflect.deleteProperty(globalThis, 'ClipboardItem');
  const spy = vi.spyOn(navigator.clipboard, 'writeText').mockImplementation((text) => {
    held.push(text);
    return Promise.resolve();
  });
  onTestFinished(() => {
    spy.mockRestore();
  });
  return held;
};
const press = async ({ page }: OpenPage, selector: string): Promise<void> => {
  await act(async () => {
    page.querySelector<HTMLElement>(selector)?.click();
    await Promise.resolve();
  });
};
const sent = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('command.send').map(({ params }) => (params as { args: unknown }).args);
const valueOf = ({ page }: OpenPage, selector: string): string | undefined =>
  page.querySelector<HTMLTextAreaElement>(selector)?.value;

const waitsToo = (who: string, text: string): OpenPage =>
  openChat({}, [from(who, text)], [waiting(who, text)]);
const messages = ({ page }: OpenPage): Element[] => [...page.querySelectorAll('.me > .ag')];
const childrenOf = (one: Element | undefined): string[] =>
  [...(one?.children ?? [])].map(({ tagName }) => tagName);
// What Tab comes to.
const stops = ({ page }: OpenPage, where: string): (string | null)[] =>
  [...page.querySelectorAll<HTMLElement>(`${where} :is(button, code[role])`)]
    .filter(({ tabIndex }) => tabIndex === 0)
    .map((found) => found.getAttribute('aria-label') ?? found.textContent);

test('the numbers of a list are those that were typed, with room for the longest', () => {
  const text = '1. a\n\n   5. b\n   5. c\n999999999. d';
  const { page } = openChat({}, [from('operator', text), ['msg.agent', { turn: 't1', text }]]);
  const numbers = [...page.querySelectorAll('.ag li')].map((item) => item.getAttribute('value'));
  // The second is the agent's.
  expect(numbers).toEqual(['1', '5', '5', '999999999', null, null, null, null]);
  expect(page.querySelector<HTMLElement>('.me ol')?.style.paddingInlineStart).toBe('10.5ch');
});

test('it is drawn as it was typed for the eye, in the chat, sent and waiting', () => {
  const one = waitsToo('operator', typed);
  one.box(() => {
    one.parts.actions.send(idOf('one'), typed, 'queue');
  });
  const all = messages(one);
  const blocks = ['P', 'HR', 'P', 'UL', 'DIV', 'P'];
  expect(all.map((message) => childrenOf(message))).toEqual([blocks, blocks, blocks]);
  expect(new Set(all.map(({ textContent }) => textContent)).size).toBe(1);
  expect(all[0]?.querySelector('li')?.textContent).toBe('one\ntwo');
  expect(all[0]?.querySelector('p code')?.textContent).toBe('a\nb');
});

test('an order of another session that waits is drawn as it will be in the chat', () => {
  const lead = `session:${idOf('two')}`;
  const text = 'Title\n---\n1. **a**';
  const one = waitsToo(lead, text);
  const [there, waits] = [...one.page.querySelectorAll('.them > .ag')];
  expect(there?.querySelector('h4')?.textContent).toBe('Title');
  expect(waits?.innerHTML).toBe(there?.innerHTML);
});

test('what Flux told the agent stays letter for letter', () => {
  const one = openChat({}, [from('flux', '**a**')]);
  expect(one.page.querySelector('.them > .words')?.textContent).toBe('**a**');
});

test('no message looks like what Flux says beside it', () => {
  const words = '> Read by the agent\n\n###### From Flux:\n\n<p class="small muted">Sent</p>';
  const one = waitsToo('operator', words);
  const all = messages(one);
  expect(all.flatMap((message) => [...message.querySelectorAll('.small, output')])).toEqual([]);
  expect(all.map(({ textContent }) => textContent)).toEqual([
    'Read by the agentFrom Flux:<p class="small muted">Sent</p>',
    'Read by the agentFrom Flux:<p class="small muted">Sent</p>',
  ]);
  const beside = [...one.page.querySelectorAll('.me > .small')];
  expect(beside.map(({ textContent }) => textContent)).toEqual(['Given to the agent']);
  expect(one.page.querySelector('.waits > .acts output')).not.toBeNull();
});

test('copied, answered and changed it is exactly what was typed', async () => {
  const held = clipboard();
  const one = waitsToo('operator', typed);
  await press(one, '[aria-label="Copy message"]');
  await press(one, '.item [data-code]');
  await press(one, '.item [aria-label="Copy code"]');
  expect(held).toEqual([typed, 'a\nb', 'ls  -l']);
  const info = { name: 'Workshop', version: '3.0.1', addresses: null, relays: null };
  one.box(() => {
    one.seam.line.entries(madeValue(300, 'box.info', { ...info, features: ['reply'] }));
  });
  await press(one, '[aria-label="Reply"]');
  expect(one.page.querySelector('.comp .reply')?.textContent).toBe(
    'In reply to your own message: Title',
  );
  one.click('Edit');
  expect(valueOf(one, '[aria-label="Change the message"]')).toBe(typed);
});

test('the agent gets what was typed, and so does whoever sends it again', () => {
  const one = openChat({});
  one.box(() => {
    one.parts.actions.send(idOf('one'), typed, 'queue');
  });
  expect(sent(one)).toMatchObject([{ message: { text: typed } }]);
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('command.send'), 'not_allowed');
  });
  one.click('Edit and send again');
  expect(valueOf(one, '.comp textarea')).toBe(typed);
});

test('the quote of an answer is one line of plain text', () => {
  const reply = { entry: { log: `${box}.run1`, seq: 1 }, from: 'operator', text: '**a** `b`\n- c' };
  const one = openChat({}, [from('operator', 'Yes', { reply })]);
  const chip = one.page.querySelector('.me > .reply');
  expect(chip?.textContent).toBe('In reply to your own message: **a** `b`');
  expect(chip?.querySelector('strong, code')).toBeNull();
});

test('all that copies in it is one stop for Tab, with the row below, or by itself as long as it waits', () => {
  clipboard();
  const text = 'Run `a` and `b`\n\n```sh\nls\n```';
  const one = waitsToo('operator', text);
  expect(stops(one, '.item')).toEqual(['a']);
  expect(stops(one, '.waits .me')).toEqual(['a']);
  expect(one.page.querySelector('.waits .does')).toBeNull();
});

test('a link opens elsewhere, no picture is loaded and no HTML is made', () => {
  const text =
    '![a](https://example.invalid/c.png) [b](javascript:alert(1)) <img src=x onerror=alert(1)>';
  const one = waitsToo('operator', text);
  expect(one.page.querySelectorAll('.me img')).toHaveLength(0);
  const links = [...one.page.querySelectorAll('.me a')];
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    'https://example.invalid/c.png',
    'https://example.invalid/c.png',
  ]);
  expect(links.map((link) => link.getAttribute('rel'))).toEqual([
    'noopener noreferrer',
    'noopener noreferrer',
  ]);
});

test('one that cannot be read is shown letter for letter', () => {
  const text = `${'> '.repeat(100)}a`;
  const one = waitsToo('operator', text);
  expect(
    [...one.page.querySelectorAll('.me .words')].map(({ textContent }) => textContent),
  ).toEqual([text, text]);
});
