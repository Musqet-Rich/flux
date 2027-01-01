// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import { mount } from '../../test/mount.ts';
import { openChat } from '../../test/open-chat.ts';
import { Markdown } from './Markdown.tsx';

const drawn = (text: string): string => renderToStaticMarkup(<Markdown text={text} />);

test('draws headings, emphasis, line breaks, quotes and a divider', () => {
  expect(drawn('# One\n\na **b** *c* ~~d~~ `e`  \nf\ng\n\n> h\n\n---')).toBe(
    '<h3 class="words" dir="auto">One</h3>' +
      '<p class="words" dir="auto">a <strong>b</strong> <em>c</em> <del>d</del> <code>e</code><br/>f\ng</p>' +
      '<blockquote><p class="words" dir="auto">h</p></blockquote><hr/>',
  );
});

test('draws lists inside lists, with their numbers and what is done', () => {
  const page = mount(<Markdown text={'9. a\n   - [x] b\n   - [ ] c\n10. d'} />);
  expect(page.querySelector('ol')?.getAttribute('start')).toBe('9');
  expect(page.querySelectorAll('ol > li')).toHaveLength(2);
  const inner = [...page.querySelectorAll('ol ul > li')].map(({ textContent }) => textContent);
  expect(inner[0]).toMatch(/^Done: .*b$/u);
  expect(inner[1]).toMatch(/^To do: .*c$/u);
});

test('draws a table that scrolls by itself', () => {
  const page = mount(<Markdown text={'| a | b |\n|---|--:|\n| **c** | `d|` |\n| e |'} />);
  expect(page.querySelector('.wide > table')).not.toBeNull();
  expect(page.querySelectorAll('th')).toHaveLength(2);
  expect(page.querySelectorAll('tbody tr')).toHaveLength(2);
  expect(page.querySelector('td strong')?.textContent).toBe('c');
  expect(page.querySelector('td.to-right')).not.toBeNull();
});

test('code and tables that scroll can be reached with the keys, and have a name', () => {
  const page = mount(<Markdown text={'```\na\n```\n\n| a |\n|---|\n| b |'} />);
  const reached = [...page.querySelectorAll('[tabindex="0"]')];
  expect(reached.map((one) => one.getAttribute('aria-label'))).toEqual(['Code', 'Table']);
});

test('a link opens elsewhere, and a picture is never loaded', () => {
  const at = 'https://example.invalid/';
  const site = '<bdi class="muted" dir="ltr">(example.invalid)</bdi></span>';
  // The link and its site are one, so nothing can put the site beside another link.
  const open = '<span class="link-and-site">';
  expect(drawn(`[a](${at}) ![b](${at}c.png)`)).toBe(
    `<p class="words" dir="auto">${open}<a href="${at}" target="_blank" rel="noopener noreferrer">a</a> ${site} ` +
      `${open}<a href="${at}c.png" target="_blank" rel="noopener noreferrer">b</a> ${site}</p>`,
  );
  expect(drawn('[a](javascript:alert(1))')).not.toContain('<a');
  expect(drawn('<img src=x onerror=alert(1)>')).not.toContain('<img');
});

test('shows the plain text of what cannot be read', () => {
  const text = `${'> '.repeat(100)}a`;
  const page = mount(<Markdown text={text} />);
  expect(page.textContent).toBe(text);
});

test('code shows its hidden characters, and is copied as it was written', async () => {
  const page = mount(<Markdown text={'```sh\nnpm  test &amp;\u200B\n```'} />);
  expect(page.querySelector('pre')?.textContent).toBe('npm  test &amp;[U+200B]');
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const button = page.querySelector('button');
  expect(button?.getAttribute('aria-label')).toBe('Copy code');
  await act(async () => {
    button?.click();
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledWith('npm  test &amp;\u200B');
  expect(button?.textContent).toBe('Copied');
  expect(button?.getAttribute('aria-label')).toBe('Copied');
  expect(button?.querySelector('.icon-done')).not.toBeNull();
  writeText.mockRejectedValue(new DOMException('no', 'NotAllowedError'));
  await act(async () => {
    button?.click();
    await Promise.resolve();
  });
  // It can be read, and not only heard.
  expect(button?.textContent).toBe('Not copied');
  expect(button?.querySelector('.unseen')).toBeNull();
  expect(button?.querySelector('.icon-warning')).not.toBeNull();
  writeText.mockRestore();
});

test('code in a sentence shows its hidden characters, and they do nothing to the rest', () => {
  const page = mount(
    <Markdown text={'Run `rm \u202Eabc` then [x](https://example.invalid/) and more'} />,
  );
  expect(page.querySelector('code .hidden-mark')?.textContent).toBe('[U+202E]');
  expect(page.textContent).toBe('Run rm [U+202E]abc then x (example.invalid) and more');
});

test('while a text is written, what is above its end stays the same', () => {
  const page = mount(null);
  const root = createRoot(page);
  const show = (text: string): void => {
    act(() => {
      root.render(<Markdown text={text} isWriting />);
    });
  };
  show('# One\n\n```sh\nnpm te');
  const [heading, code] = [...page.children];
  expect(code?.querySelector('pre')?.textContent).toBe('npm te');
  show('# One\n\n```sh\nnpm test\n```\n\nThen\n-');
  expect([...page.children].slice(0, 2)).toEqual([heading, code]);
  expect(page.children[0]).toBe(heading);
  expect(page.children[1]).toBe(code);
  expect(page.querySelector('h4')).toBeNull();
  show('# One\n\n```sh\nnpm test\n```\n\nThen\n- a');
  expect(page.querySelector('li')?.textContent).toBe('a');
  act(() => {
    root.unmount();
  });
});

test('in a chat what the operator wrote is formatted like the reply', () => {
  const text = '1. **a**\n\n---\n[b](https://example.invalid/)';
  const { page } = openChat({}, [
    ['msg.user', { id: 'message-1', turn: 't1', from: 'operator', text, attachments: [] }],
    ['msg.agent', { turn: 't1', text }],
  ]);
  const [mine, its] = [...page.querySelectorAll('.ag')].map(({ innerHTML }) => innerHTML);
  // Only an item of theirs has the number that was typed.
  expect(mine?.replace(' value="1"', '')).toBe(
    its?.replace('<span class="unseen">Agent:</span>', ''),
  );
  expect(page.querySelectorAll('.me :is(ol, strong, hr)')).toHaveLength(3);
});
