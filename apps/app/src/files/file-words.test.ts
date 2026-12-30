import { attachmentLimits } from '@flux/protocol';
import { expect, test } from 'vitest';

import { box } from '../../test/hand-line.ts';
import { limitsText } from './limits-text.ts';
import { safeFileName } from './safe-file-name.ts';
import { sizeText } from './size-text.ts';
import { wayText } from './way-text.ts';
import { whyNoFiles } from './why-no-files.ts';

const mega = 1_048_576;
const many = (count: number, size: number): { name: string; size: number }[] =>
  Array.from({ length: count }, (_, at) => ({ name: `${String(at)}.txt`, size }));

test('a size is said in few digits, and never as 1024 of a unit', () => {
  const sizes = [0, 1023, 1024, 1536, 10_200, mega - 1, mega, 20 * mega];
  expect(sizes.map((size) => sizeText(size))).toEqual([
    '0 bytes',
    '1023 bytes',
    '1 KB',
    '1.5 KB',
    '10 KB',
    '1 MB',
    '1 MB',
    '20 MB',
  ]);
});

test('up to the limits nothing is said, and past each of them what to do', () => {
  const { file, files, message } = attachmentLimits;
  expect(limitsText([])).toBeUndefined();
  expect(limitsText(many(files, 1))).toBeUndefined();
  expect(limitsText([...many(2, file), ...many(1, message - 2 * file)])).toBeUndefined();
  expect(limitsText(many(1, file + 1))).toContain('“0.txt” is larger than 20 MB');
  expect(limitsText(many(files + 1, 1))).toContain('20 files, and this one has 21');
  expect(limitsText([...many(2, file), ...many(1, message - 2 * file + 1)])).toContain('50 MB');
});

test('a file is saved under a name that is no path, keeps its ending and does not lie', () => {
  const names = [
    '../../etc/passwd',
    '.zshrc',
    'a\nb.txt',
    'gpj.\u202Eexe',
    'C:\\x|y.txt ',
    '..',
    '',
  ];
  expect(names.map((name) => safeFileName(name))).toEqual([
    '_.._etc_passwd',
    'zshrc',
    'a_b.txt',
    'gpj._exe',
    'C__x_y.txt',
    'file',
    'file',
  ]);
  const long = safeFileName(`${'x'.repeat(290)}.pdf`);
  expect([long.length, long.endsWith('x.pdf')]).toEqual([120, true]);
  expect(safeFileName('x'.repeat(200))).toHaveLength(120);
});

test('says how far a file has come, and when it cannot go on from here', () => {
  const way = { size: 1000, upload: undefined, arrived: undefined, isUp: true };
  const upload = { has: 999, size: 1000, state: 'going' as const };
  expect(wayText({ ...way, upload })).toBe('99% sent');
  expect(wayText({ ...way, upload: { ...upload, has: 0 }, isUp: false })).toBe(
    '0% sent. It goes on once your box can be reached.',
  );
  expect(wayText({ ...way, upload: { ...upload, state: 'waits', code: 'disk_full' } })).toContain(
    'The disk of your box is full',
  );
  expect(wayText({ ...way, upload: { ...upload, state: 'waits', code: 'too_much' } })).toContain(
    'too many files',
  );
  expect(wayText({ ...way, upload: { ...upload, state: 'failed', code: 'unread' } })).toBe(
    'Not sent: this device cannot read it any more.',
  );
  expect(wayText({ ...way, upload: { ...upload, state: 'done' } })).toBeUndefined();
  expect(wayText(way)).toBeUndefined();
  expect(wayText({ ...way, arrived: 1000 })).toBeUndefined();
  expect(wayText({ ...way, arrived: 430 })).toMatch(/^43% has come\. .*page where it was added/u);
});

test('says why no file can be added: no line, another box, or an old one', () => {
  const line = {
    state: 'ready' as const,
    box,
    version: '3.0.0',
    features: ['attachments'],
    ahead: 0,
  };
  expect(whyNoFiles(line, box)).toBeUndefined();
  const { box: anyBox } = {} as { box?: string };
  expect(whyNoFiles(line, anyBox)).toBeUndefined();
  expect(whyNoFiles(line, 'another')).toContain('this is another one');
  expect(whyNoFiles({ ...line, features: [] }, box)).toContain('too old');
  expect(whyNoFiles({ state: 'closed' }, box)).toContain('once your box can be reached');
});
