import { expect, test } from 'vitest';

import { cutEnds } from './cut-ends.ts';

test('cuts the end and the empty lines before the first, and not the blanks of that line', () => {
  expect(cutEnds('\n \t\r\n  if (a) {\n    b();\n  }\n \n')).toBe('  if (a) {\n    b();\n  }');
  expect(cutEnds('Hello')).toBe('Hello');
  expect(cutEnds(' \n\n ')).toBe('');
  expect(cutEnds('')).toBe('');
});
