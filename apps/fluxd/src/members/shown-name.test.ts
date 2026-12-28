import { expect, test } from 'vitest';

import { shownName } from './shown-name.ts';

test.each([
  ['Kitchen tablet', 'Kitchen tablet'],
  ['  Zoë’s 手机 📱 ', 'Zoë’s 手机 📱'],
  ['one\ntwo\r\n\tthree\u2028four\u2029five', 'one two three four five'],
  ['\u001B[2Jgone\u0007', '[2Jgone'],
  ['a\u009Bb', 'a b'],
  ['\u202Egnp.exe\u202C\u2066x\u2069\u200F', 'gnp.exex'],
  ['half \uD83D and \uDCF1', 'half and'],
  ['a\u200Bb\uFEFFc\u3164d\u00ADe', 'abcde'],
  ['note\uFFF9d', 'noted'],
  ['priv\uE000ate', 'private'],
])('%j is shown as %j', (name, shown) => {
  expect(shownName(name)).toBe(shown);
});

test.each([undefined, '', '  ', '\u202E\u200B', '\n'])('nothing is left to show of %j', (name) => {
  expect(shownName(name)).toBeUndefined();
});
