// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { mount } from '../../test/mount.ts';
import { openChat } from '../../test/open-chat.ts';
import styles from '../styles/maths.css?raw';
import { Markdown } from './Markdown.tsx';

// Once Temml is there. It is loaded for the first formula of this file.
const drawn = async (text: string, by: 'agent' | 'person' = 'agent'): Promise<HTMLElement> => {
  const page = mount(<Markdown text={text} by={by} />);
  await act(async () => {
    await import('../maths/make-maths.ts');
  });
  await vi.waitFor(() => {
    expect(page.querySelector('math')).not.toBeNull();
  });
  return page;
};

test('until it can be drawn a formula is shown as it was written', () => {
  expect(renderToStaticMarkup(<Markdown text={'so $x^2$ is\n\n$$\ny\n$$\n\nend'} />)).toBe(
    '<p class="words" dir="auto">so $x^2$ is</p>' +
      '<p class="words" dir="auto">$$\ny\n$$</p>' +
      '<p class="words" dir="auto">end</p>',
  );
});

test.each(['agent', 'person'] as const)('draws a formula of the %s', async (by) => {
  const page = await drawn('so $x^2$ is **b**\n\n$$\n\\frac{a}{b}\n$$', by);
  const [inLine, inBlock] = page.querySelectorAll('math');
  expect(inLine?.namespaceURI).toBe('http://www.w3.org/1998/Math/MathML');
  expect(inLine?.outerHTML).toContain('<msup><mi>x</mi>');
  expect(inLine?.parentElement?.textContent).toBe('so x2 is b');
  expect(inBlock?.getAttribute('display')).toBe('block');
  // It scrolls by itself, so the keys reach it.
  const line = inBlock?.parentElement;
  expect(line?.className).toBe('formula');
  expect(line?.getAttribute('tabindex')).toBe('0');
  expect(line?.getAttribute('aria-label')).toBe('Formula');
});

test('what cannot be drawn is shown as it was written, and the rest is drawn', async () => {
  const page = await drawn('$x$ and $\\nosuch{y}$\n\n$$\n\\sout{x}\n$$');
  expect(page.querySelectorAll('math')).toHaveLength(1);
  expect([...page.querySelectorAll('.words')].map(({ textContent }) => textContent)).toEqual([
    'x and $\\nosuch{y}$',
    '$$\n\\sout{x}\n$$',
  ]);
});

test('no style, link, name or class of a formula comes into the page', async () => {
  const page = await drawn(
    [
      '$x$',
      '$\\color{red}{x}\\label{top}$',
      '$\\href{https://example.invalid}{x}$',
      '$\\class{dot}{x}\\id{root}{x}\\style{position:fixed}{x}$',
      '$$\\begin{array}{|c:c|}\\hline a&b\\\\\\hline\\end{array}$$',
      '$\\boxed{x}\\cancel{y}$',
    ].join('\n\n'),
  );
  expect(page.querySelectorAll('math').length).toBeGreaterThan(3);
  expect(page.querySelectorAll('[style], [id], [href], a')).toHaveLength(0);
  const classes = [...page.querySelectorAll('math [class]')].flatMap((one) =>
    one.getAttribute('class')?.split(' '),
  );
  expect(classes.length).toBeGreaterThan(3);
  expect(classes.filter((name) => name?.startsWith('maths-') !== true)).toEqual([]);
});

const sides = ['top', 'right', 'bottom', 'left'];
const words = [
  'left right center bold italic rule boxed cancel'.split(' '),
  'close-left close-right far-left far-right'.split(' '),
  sides.flatMap((side) => ['solid', 'dashed', 'double'].map((kind) => `${side}-${kind}`)),
].flat();

test.each(words)('the style sheet has what is drawn for %s', (word) => {
  expect(styles).toContain(`.maths-${word} {`);
});

test('a formula that is written on stays the same element', async () => {
  const page = await drawn('$x$');
  const more = mount(null);
  const root = createRoot(more);
  const show = (text: string): void => {
    act(() => {
      root.render(<Markdown text={text} isWriting />);
    });
  };
  show('$x$ and');
  const first = more.querySelector('math');
  show('$x$ and $y$ and **more');
  expect(more.querySelector('math')).toBe(first);
  expect(more.querySelectorAll('math')).toHaveLength(2);
  expect(page.querySelectorAll('math')).toHaveLength(1);
  act(() => {
    root.unmount();
  });
});

test('a message with a formula is copied as it was written', async () => {
  const text = 'so $x^2$\n\n$$\ny\n$$';
  const { page } = openChat({}, [['msg.agent', { turn: 't1', text }]]);
  await vi.waitFor(() => {
    expect(page.querySelectorAll('math')).toHaveLength(2);
  });
  Reflect.deleteProperty(globalThis, 'ClipboardItem');
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  await act(async () => {
    page.querySelector<HTMLButtonElement>('[aria-label="Copy message"]')?.click();
    await Promise.resolve();
  });
  expect(write).toHaveBeenCalledWith(text);
  write.mockRestore();
});
