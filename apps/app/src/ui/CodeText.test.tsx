import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import { ChangedLines } from './ChangedLines.tsx';
import { FileLines } from './FileLines.tsx';

const mark = (code: string): string => `<span class="hidden-mark">[U+${code}]</span>`;

test('changed lines show the characters that cannot be seen', () => {
  const lines = [' same', '-a\u200Bb', '+a\u202Eb'];
  const drawn = renderToStaticMarkup(<ChangedLines pieces={[{ before: 1, after: 1, lines }]} />);
  expect(drawn).toContain(
    `<span> same</span><del>-a${mark('200B')}b</del><ins>+a${mark('202E')}b</ins>`,
  );
});

test('the text of a file shows them too', () => {
  const drawn = renderToStaticMarkup(<FileLines texts={['a\u2066', 'שלום 👩🏽‍💻\r\n']} />);
  expect(drawn).toContain(`<span>a${mark('2066')}</span><span>שלום 👩🏽‍💻\r\n</span>`);
});
