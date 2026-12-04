import { expect, test } from 'vitest';

import { claudeMdStarter } from './claude-md-starter.ts';

const blank = claudeMdStarter.blankAnswers();

test('missing and whitespace-only files read as blank; any text does not', () => {
  expect(claudeMdStarter.isBlank('')).toBe(true);
  expect(claudeMdStarter.isBlank(' \n\t\r\n ')).toBe(true);
  expect(claudeMdStarter.isBlank(' x ')).toBe(false);
});

test('asks before destructive actions by default and builds a document from that alone', () => {
  expect(blank.askFirst).toBe(true);
  expect(claudeMdStarter.build(blank)).toBe(
    '# Working with me\n\n- Ask before anything destructive or outward-facing: deleting files or data, force-pushing or rewriting history, publishing, or sending anything on my behalf.\n',
  );
});

test('nothing answered builds nothing, whitespace counting as nothing', () => {
  expect(
    claudeMdStarter.build({
      ...blank,
      askFirst: false,
      name: '  ',
      conventions: '\n ',
      other: ' ',
    }),
  ).toBe('');
});

test('every answer becomes its line or section, trimmed, in a fixed order', () => {
  const text = claudeMdStarter.build({
    name: ' Rich ',
    length: 'brief',
    askFirst: true,
    conventions: '\nTypeScript, strict.\n- pnpm only\n',
    commits: 'branch',
    other: '  British spelling.  ',
  });
  expect(text).toBe(
    [
      '# Working with me',
      '',
      '- Call me Rich.',
      '- Keep answers short: lead with the answer, skip the preamble and the recap.',
      '- Ask before anything destructive or outward-facing: deleting files or data, force-pushing or rewriting history, publishing, or sending anything on my behalf.',
      '- Commit in small steps on a branch and open a pull request; never merge it or push to main yourself.',
      '',
      '## Languages and conventions',
      '',
      'TypeScript, strict.',
      '- pnpm only',
      '',
      '## Notes',
      '',
      'British spelling.',
      '',
    ].join('\n'),
  );
});

test('free text alone builds a document without an empty rule list', () => {
  expect(claudeMdStarter.build({ ...blank, askFirst: false, other: 'Be kind.' })).toBe(
    '# Working with me\n\n## Notes\n\nBe kind.\n',
  );
});

test('each choice has a label, and only "No preference" adds no line', () => {
  const choices = [...claudeMdStarter.lengths, ...claudeMdStarter.commits];
  expect(choices.every((c) => c.label !== '')).toBe(true);
  expect(choices.filter((c) => c.line === '').map((c) => c.label)).toEqual([
    'No preference',
    'No preference',
  ]);
  expect(claudeMdStarter.build({ ...blank, askFirst: false, length: 'thorough' })).toContain(
    '- Explain your reasoning',
  );
  expect(claudeMdStarter.build({ ...blank, askFirst: false, commits: 'ask' })).toContain(
    '- Commit and push only when I ask.',
  );
  expect(claudeMdStarter.build({ ...blank, askFirst: false, length: 'balanced' })).toContain(
    '- Answer in a few sentences',
  );
});
