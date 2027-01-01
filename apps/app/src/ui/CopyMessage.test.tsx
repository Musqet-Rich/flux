// @vitest-environment happy-dom
import { act } from 'react';
import { expect, onTestFinished, test, vi } from 'vitest';

import { until } from '../../test/hand-files.ts';
import { idOf, madeState } from '../../test/made-row.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';

const base64 = (text: string): string => btoa(text).replaceAll('=', '');
const clipboard = (): string[] => {
  const held: string[] = [];
  // A browser that takes no promise, so that what is written is seen.
  Reflect.deleteProperty(globalThis, 'ClipboardItem');
  const spy = vi.spyOn(navigator.clipboard, 'writeText').mockImplementation((text) => {
    held.push(text);
    return Promise.resolve();
  });
  onTestFinished(() => {
    spy.mockRestore();
    vi.unstubAllGlobals();
  });
  return held;
};

const said = (from: string, text: string, more: object = {}): [string, object] => [
  'msg.user',
  {
    id: `message-message-message-${String(text.length)}`,
    turn: 't1',
    from,
    text,
    attachments: [],
    ...more,
  },
];
const answer = (text: string, more: object = {}): [string, object] => [
  'msg.agent',
  { turn: 't1', text, ...more },
];

// The copy button of the message that is the one with this number.
const buttonOf = ({ page }: OpenPage, at: number): HTMLButtonElement | null =>
  [...page.querySelectorAll('.item')]
    .at(at)
    ?.querySelector<HTMLButtonElement>('[aria-label="Copy message"]') ?? null;
const press = async (one: OpenPage, at: number): Promise<void> => {
  await act(async () => {
    buttonOf(one, at)?.click();
    await Promise.resolve();
  });
};
const spoken = ({ page }: OpenPage): string | null | undefined =>
  page.querySelector('.msgs ~ output.unseen')?.textContent;

test('each message of a person, an agent and another session is copied as it was written', async () => {
  const held = clipboard();
  const [mine, its, theirs] = ['**a** <b>', '# One\n\n- `x`\u200B\n', '1. *order*'] as const;
  const one = openChat({}, [
    said('operator', mine),
    answer(its),
    said(`session:${idOf('two')}`, theirs),
  ]);
  await press(one, 0);
  await press(one, 1);
  await press(one, 2);
  expect(held).toEqual([mine, its, theirs]);
  expect(spoken(one)).toBe('Copied');
});

const nameOf = (one: Element): string | null => one.getAttribute('aria-label') ?? one.textContent;
// What Tab comes to in the message with this number.
const stopsOf = ({ page }: OpenPage, at: number): (string | null)[] =>
  [
    ...([...page.querySelectorAll('.item')]
      .at(at)
      ?.querySelectorAll<HTMLElement>('button, a, code') ?? []),
  ]
    .filter(({ tabIndex }) => tabIndex === 0)
    .map((found) => nameOf(found));
const arrow = (name: string): void => {
  act(() => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    document.activeElement?.dispatchEvent(event);
  });
};
const at = (): string | null | undefined =>
  document.activeElement ? nameOf(document.activeElement) : undefined;

test('all that copies in a message is one stop for Tab, and the arrows go on to the row below', () => {
  clipboard();
  const text = 'Run `a`, see [it](https://example.invalid/)\n\n```sh\nls\n```\n\nthen `b`';
  const one = openChat({}, [answer(text), answer('None')]);
  expect(stopsOf(one, 0)).toEqual(['a', 'it']);
  expect(stopsOf(one, 1)).toEqual(['Copy message']);
  act(() => {
    one.page.querySelector<HTMLElement>('[data-code]')?.focus();
  });
  const way: (string | null | undefined)[] = [at()];
  for (const name of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) {
    arrow(name);
    way.push(at());
  }
  expect(way).toEqual(['a', 'Copy code', 'b', 'Copy message', 'Copy message', 'b']);
  expect(stopsOf(one, 0)).toEqual(['it', 'b']);
});

test('a button that comes into the row later, or goes, leaves it one stop', async () => {
  clipboard();
  const one = openChat({}, [answer('Run `a`')]);
  const row = one.page.querySelector('.does');
  const more = document.createElement('button');
  more.textContent = 'More';
  row?.prepend(more);
  await vi.waitFor(() => {
    expect(more.tabIndex).toBe(-1);
  });
  more.focus();
  expect(stopsOf(one, 0)).toEqual(['More']);
  arrow('ArrowRight');
  expect(at()).toBe('Copy message');
  more.focus();
  more.remove();
  await vi.waitFor(() => {
    expect(stopsOf(one, 0)).toEqual(['a']);
  });
});

test('what Flux said, a report and a message without words have no row', () => {
  const report = { kind: 'done', status: 'Ready', needs: 'none' };
  const one = openChat({}, [
    said('flux', 'Carry on'),
    ['report', { id: 'report-report-report-01', turn: 't1', ...report }],
    said('operator', '', {
      attachments: [
        { id: 'paper-paper-paper-paper-1', name: 'a.txt', size: 1, mime: 'text/plain' },
      ],
    }),
  ]);
  expect(one.page.querySelectorAll('.item')).toHaveLength(3);
  expect(one.page.textContent).toContain('Ready');
  expect(one.page.textContent).toContain('a.txt');
  expect(one.page.querySelector('.does')).toBeNull();
});

test('nor has a message that waits, or an answer that is still being written', () => {
  const message = { text: 'Later', attachments: [] };
  const item = { from: 'operator', mode: 'queue', status: 'waiting', message };
  const turn = { id: 't2', openedBy: 'message' } as const;
  const row = { state: madeState({ run: 'working', doing: 'turn', turn }) };
  const one = openChat(row, [], [{ id: 'waits-waits-waits-waits-1', ...item }]);
  one.box(() => {
    const written = { session: idOf('one'), turn: 't2', at: 0, text: 'Half an answer' };
    one.seam.line.live('stream', written);
  });
  expect(one.page.textContent).toContain('Half an answer');
  expect(one.page.textContent).toContain('Later');
  expect(one.page.querySelector('.does')).toBeNull();
});

test('a message that was cut is loaded first and copied whole, and the chat stays as it is', async () => {
  const held = clipboard();
  const one = openChat({}, [answer('start', { whole: 'w1' })]);
  await press(one, 0);
  expect(held).toEqual([]);
  expect(buttonOf(one, 0)?.getAttribute('aria-disabled')).toBe('true');
  await press(one, 0);
  expect(one.seam.line.asked('detail.get')).toHaveLength(1);
  const text = 'start and all the rest';
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('detail.get'), {
      data: base64(text),
      size: text.length,
    });
  });
  await until(() => {
    expect(spoken(one)).toBe('Copied');
  });
  expect(held).toEqual([text]);
  expect(buttonOf(one, 0)?.getAttribute('aria-disabled')).toBe('false');
  expect(one.page.querySelector('.ag')?.textContent).toContain('This text is longer.');
});

test('and is not copied at all if the rest cannot be loaded', async () => {
  const held = clipboard();
  const one = openChat({}, [answer('start', { whole: 'w1' })]);
  await press(one, 0);
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('detail.get'), 'not_found');
  });
  await until(() => {
    expect(spoken(one)).toBe('Not copied');
  });
  expect(held).toEqual([]);
  expect(buttonOf(one, 0)?.getAttribute('aria-disabled')).toBe('false');
});

test('what came of it is said for a moment, and the message it is about stays as it was', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  clipboard();
  const one = openChat({}, [answer('Run it')]);
  const before = one.page.querySelector('.col')?.innerHTML;
  await press(one, 0);
  expect(one.page.querySelector('.copied')?.textContent).toBe('Copied');
  expect(one.page.querySelector('.copied')?.getAttribute('aria-hidden')).toBe('true');
  expect(one.page.querySelector('.col')?.innerHTML).toBe(before);
  act(() => {
    vi.runOnlyPendingTimers();
  });
  expect(one.page.querySelector('.copied')).toBeNull();
  expect(spoken(one)).toBe('');
});

const bring = (one: OpenPage, data: string, size = 3): void => {
  one.box(() => {
    const asked = one.seam.line.last('detail.get');
    one.seam.line.answer(asked, { data, size });
  });
};

test('a mark at the start of a cut message is copied too', async () => {
  const held = clipboard();
  const one = openChat({}, [answer('start', { whole: 'w1' })]);
  await press(one, 0);
  // The three bytes of U+FEFF, and "a".
  bring(one, '77u_YQ', 4);
  await until(() => {
    expect(held).toEqual(['\uFEFFa']);
  });
});

test('a newer copy counts, and one that is loaded slowly is not written over it', async () => {
  const held = clipboard();
  const one = openChat({}, [answer('start', { whole: 'w1' }), answer('newer')]);
  await press(one, 0);
  await press(one, 1);
  bring(one, 'b2xk');
  await until(() => {
    expect(buttonOf(one, 0)?.getAttribute('aria-disabled')).toBe('false');
  });
  expect(held).toEqual(['newer']);
  expect(spoken(one)).toBe('Copied');
});

test('if the button has gone meanwhile it is only said, and shown nowhere', async () => {
  const held = clipboard();
  const one = openChat({}, [answer('start', { whole: 'w1' })]);
  await press(one, 0);
  const gone = vi.spyOn(Element.prototype, 'isConnected', 'get').mockReturnValue(false);
  bring(one, 'YWxs');
  await until(() => {
    expect(spoken(one)).toBe('Copied');
  });
  expect(held).toEqual(['all']);
  expect(one.page.querySelector('.copied')).toBeNull();
  gone.mockRestore();
});

test('a longer text that was shown whole is copied without loading it again', async () => {
  const held = clipboard();
  const one = openChat({}, [answer('start', { whole: 'w1' })]);
  one.click('Show all of it');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('detail.get'), {
      data: base64('start, all'),
      size: 10,
    });
  });
  await until(() => {
    expect(one.page.querySelector('.ag')?.textContent).toContain('start, all');
  });
  await press(one, 0);
  expect(held).toEqual(['start, all']);
  expect(one.seam.line.asked('detail.get')).toHaveLength(1);
});
