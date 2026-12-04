import { expect, test } from 'vitest';

import { entryText } from './entry-text.ts';

test.each([
  ['one\ntwo\r\n\tthree  four ', 'one two three four'],
  ['see [flux] 7 and [FLUX wake]', 'see \\[flux] 7 and \\[FLUX wake]'],
  ['plain', 'plain'],
])('%j clips to %j', (text, clipped) => {
  expect(entryText.clip(text)).toBe(clipped);
});

test('the cap is 600 characters, ending on an ellipsis', () => {
  const out = entryText.clip('a'.repeat(700));
  expect(out).toHaveLength(600);
  expect(out.endsWith('a…')).toBe(true);
  expect(entryText.clip('a'.repeat(600))).toBe('a'.repeat(600));
});

test('the cap never splits a surrogate pair', () => {
  const out = entryText.clip(`${'a'.repeat(598)}😀${'b'.repeat(10)}`);
  expect(out).toBe(`${'a'.repeat(598)}…`);
});

test('the cap counts the escape, applied before cutting', () => {
  const out = entryText.clip(`${'a'.repeat(595)}[flux${'b'.repeat(10)}`);
  expect(out).toBe(`${'a'.repeat(595)}\\[fl…`);
});

test('stopped text is the reply tail first, then the summaries', () => {
  const out = entryText.stopped('Work done.\nShall I merge?', [
    'status: a / needs: none / next: b',
  ]);
  expect(out).toBe('Work done. Shall I merge? | status: a / needs: none / next: b');
});

test('stopped text keeps the last 500 characters of the reply, and the cap cuts summaries', () => {
  const reply = `${'x'.repeat(1000)} Which branch?`;
  const out = entryText.stopped(reply, ['s'.repeat(300)]);
  expect(out).toHaveLength(600);
  expect(out.startsWith('…x')).toBe(true);
  expect(out).toContain(`${'x'.repeat(485)} Which branch? | sss`);
  expect(out.endsWith('s…')).toBe(true);
});

test('the reply tail never starts on half a surrogate pair', () => {
  const out = entryText.stopped(`a😀${'y'.repeat(498)}`, []);
  expect(out).toBe(`…${'y'.repeat(498)}`);
});

test('a stopped turn with no reply carries its summaries only', () => {
  expect(entryText.stopped('  \n', ['one', 'two'])).toBe('one | two');
});

test('report text is the summaries, then the last 200 characters after the last notify', () => {
  expect(entryText.report(['status: a / needs: none / next: b'], 0, 'All green.')).toBe(
    'status: a / needs: none / next: b | All green.',
  );
  expect(entryText.report(['done'], 0, 'z'.repeat(300))).toBe(`done | …${'z'.repeat(199)}`);
  expect(entryText.report(['done'], 0, '')).toBe('done');
});

test('the deciding summary goes first, so the cap never cuts the question', () => {
  const progress = `status: ${'p'.repeat(400)} / needs: none / next: more`;
  const question = 'status: s / needs: pick A or B / next: wait';
  const out = entryText.report([progress, progress, question, 'tail note'], 2, 'Bye.');
  expect(out).toHaveLength(600);
  expect(out.startsWith(`${question} | status: ppp`)).toBe(true);
  expect(out.endsWith('p…')).toBe(true);
});

test('a trailing question that decided leads with the text tail', () => {
  expect(entryText.report(['status: a / needs: none / next: b'], null, 'Merge it?')).toBe(
    'Merge it? | status: a / needs: none / next: b',
  );
});
