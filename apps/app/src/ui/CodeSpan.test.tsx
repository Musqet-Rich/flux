// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, onTestFinished, test, vi } from 'vitest';

import { mount } from '../../test/mount.ts';
import { CopySaid } from './CopySaid.tsx';
import { Markdown } from './Markdown.tsx';

interface Opened {
  page: HTMLElement;
  codes: HTMLElement[];
  held: string[];
  refuse: () => void;
}

const open = (...texts: string[]): Opened => {
  const held: string[] = [];
  const spy = vi.spyOn(navigator.clipboard, 'writeText').mockImplementation((text) => {
    held.push(text);
    return Promise.resolve();
  });
  onTestFinished(() => {
    spy.mockRestore();
  });
  const page = mount(
    <CopySaid>
      {texts.map((text) => (
        <div key={text} className="item">
          <Markdown text={text} />
        </div>
      ))}
    </CopySaid>,
  );
  return {
    page,
    held,
    codes: [...page.querySelectorAll<HTMLElement>('code')],
    refuse: () => {
      spy.mockRejectedValue(new DOMException('no'));
    },
  };
};
const key = async (one: HTMLElement | undefined, name: string, more = {}): Promise<boolean> => {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...more,
  });
  await act(async () => {
    one?.dispatchEvent(event);
    await Promise.resolve();
  });
  return event.defaultPrevented;
};
const click = async (one: HTMLElement | undefined): Promise<void> => {
  await act(async () => {
    one?.click();
    await Promise.resolve();
  });
};
const select = (words: ChildNode | null | undefined, end: number): void => {
  if (words) getSelection()?.setBaseAndExtent(words, 0, words, end);
};
const stops = (all: HTMLElement[]): number[] => all.map(({ tabIndex }) => tabIndex);

test('a press, Enter and Space copy code exactly, with what is only a mark on the screen', async () => {
  const { page, codes, held } = open('Run `rm \u202Eabc` now');
  const [code] = codes;
  expect(code?.textContent).toBe('rm [U+202E]abc');
  expect(code?.getAttribute('role')).toBe('button');
  await click(code);
  expect(page.querySelector('output')?.textContent).toBe('Copied');
  expect(await key(code, 'Enter')).toBe(true);
  expect(await key(code, ' ')).toBe(true);
  expect(held).toEqual(['rm \u202Eabc', 'rm \u202Eabc', 'rm \u202Eabc']);
});

test('a key that is held down, or goes with another, copies nothing', async () => {
  const { codes, held } = open('Run `a`');
  await key(codes[0], 'Enter', { repeat: true });
  expect(await key(codes[0], 'Enter', { ctrlKey: true })).toBe(false);
  expect(await key(codes[0], 'c', { metaKey: true })).toBe(false);
  expect(held).toEqual([]);
});

test('each copy is said, also if the one before is still shown', async () => {
  const { page, codes } = open('`a` `b`');
  const changes: (string | null)[] = [];
  const watch = new MutationObserver((all) => {
    for (const { addedNodes } of all)
      changes.push(...[...addedNodes].map(({ textContent }) => textContent));
  });
  for (const output of page.querySelectorAll('output'))
    watch.observe(output, { childList: true, subtree: true, characterData: true });
  await click(codes[0]);
  await click(codes[1]);
  await vi.waitFor(() => {
    expect(changes).toEqual(['Copied', 'Copied']);
  });
  watch.disconnect();
});

test('it is said if nothing was copied', async () => {
  const { page, codes, refuse } = open('Run `a`');
  refuse();
  await click(codes[0]);
  expect(page.querySelector('output')?.textContent).toBe('Not copied');
});

test('selecting a part of it copies nothing, and what is selected elsewhere does not matter', async () => {
  const { page, codes, held } = open('Run `npm test` and `b`');
  select(codes[0]?.firstChild, 3);
  await click(codes[0]);
  expect(held).toEqual([]);
  await click(codes[1]);
  expect(held).toEqual(['b']);
  getSelection()?.removeAllRanges();
  await click(codes[0]);
  expect(held).toEqual(['b', 'npm test']);
  expect(page.querySelectorAll('button')).toHaveLength(0);
});

test('a drag over it copies nothing, also where nothing was selected', async () => {
  const { codes, held } = open('Run `ls`');
  const press = async (to: number): Promise<void> => {
    await act(async () => {
      const at = { bubbles: true, detail: 1, clientY: 50 };
      codes[0]?.dispatchEvent(new MouseEvent('mousedown', { ...at, clientX: 100 }));
      codes[0]?.dispatchEvent(new MouseEvent('click', { ...at, clientX: to }));
      await Promise.resolve();
    });
  };
  await press(112);
  await press(88);
  expect(held).toEqual([]);
  await press(102);
  expect(held).toEqual(['ls']);
});

test('code in a link stays a part of the link', () => {
  const { page } = open('[see **`a`**](https://example.invalid/) and `b`');
  expect(page.querySelector('a code')?.attributes).toHaveLength(0);
  expect(page.querySelectorAll('[role="button"]')).toHaveLength(1);
});

test('all the code of a message is one stop for Tab, and the arrows go through it', async () => {
  const { codes } = open('`a` `b`\n\n- `c`', '`d`');
  expect(stops(codes)).toEqual([0, -1, -1, 0]);
  codes[0]?.focus();
  expect(await key(codes[0], 'ArrowRight')).toBe(true);
  expect(document.activeElement).toBe(codes[1]);
  await key(codes[1], 'ArrowRight');
  await key(codes[2], 'ArrowRight');
  expect(document.activeElement).toBe(codes[2]);
  expect(stops(codes)).toEqual([-1, -1, 0, 0]);
  await key(codes[2], 'ArrowLeft');
  expect(document.activeElement).toBe(codes[1]);
  expect(await key(codes[1], 'ArrowDown')).toBe(false);
  expect(await key(codes[1], 'ArrowLeft', { altKey: true })).toBe(false);
  expect(document.activeElement).toBe(codes[1]);
});

// A message that is being written. Gives back how to show its text, which says what the stops are then.
const written = (): ((text: string) => number[]) => {
  const page = mount(null);
  const root = createRoot(page);
  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
  });
  return (text) => {
    act(() => {
      root.render(
        <CopySaid>
          <div className="msgs">
            <div className="ag">
              <Markdown text={text} isWriting />
            </div>
          </div>
        </CopySaid>,
      );
    });
    return stops([...page.querySelectorAll<HTMLElement>('code')]);
  };
};

test('while a text is written there is always one stop', () => {
  const show = written();
  expect(show('`a` and `b` go')).toEqual([0, -1]);
  expect(show('`a` and `b` go\n\n`c` too')).toEqual([0, -1, -1]);
  expect(show('None, then `b` go\n\n`c` too')).toEqual([0, -1]);
  expect(show('None, then none\n\n`c` too')).toEqual([0]);
});

test('the stop is not handed to code that goes at the same time', () => {
  const show = written();
  expect(show('`a` and `b` go\n\n`c` stays')).toEqual([0, -1, -1]);
  expect(show('# None at all\n\n`c` stays')).toEqual([0]);
});

test('where nothing says what came of it, code is only code', () => {
  const page = mount(<Markdown text="Run `a`" />);
  expect(page.querySelector('code')?.attributes).toHaveLength(0);
});
