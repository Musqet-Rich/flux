import { expect, test } from 'vitest';

import type { OwnReport } from './own-report.ts';
import { type Around, type Held, ownReportWords } from './own-report-words.ts';
import { turnReport } from './turn-report.ts';

const held: OwnReport = { kind: 'stopped', needs: 'manager', code: 'held' };
const around: Around = { goesOn: false, held: [] };
const one = (text: string, more: Partial<Held> = {}): Held => ({
  isOperators: false,
  text,
  files: 0,
  ...more,
});
const statusOf = (report: OwnReport, more: Partial<Around> = {}): string =>
  ownReportWords(report, { ...around, ...more }).status;

test('who stopped it is never mixed up', () => {
  const report: OwnReport = { kind: 'stopped', needs: 'none', code: 'stopped' };
  expect(ownReportWords(report, { ...around, stoppedBy: 'operator' })).toEqual({
    ...report,
    status: 'Stopped by the operator.',
    next: 'Leave it unless they ask.',
  });
  expect(statusOf(report, { stoppedBy: 'manager' })).toBe('Stopped by its manager.');
  expect(statusOf(report, { stoppedBy: 'director' })).toBe('Stopped by the Director.');
});

test('whether it tries the service again by itself', () => {
  const first = ownReportWords({ ...held, code: 'service', needs: 'none' }, around);
  expect(first.next).toContain('It tries again by itself');
  const long = ownReportWords({ ...held, code: 'service' }, { ...around, goesOn: true });
  expect(long.next).toContain('It tries again by itself');
  const over = ownReportWords({ ...held, code: 'service' }, around);
  expect(over.next).toContain('It does not try again by itself');
});

test('what is held stands there whole, with who sent it', () => {
  const all = [one('Do this.'), one('And that.', { isOperators: true, files: 2 })];
  expect(statusOf(held, { held: all })).toBe(
    [
      'Messages are held in it, as they may be out of date by now.',
      '',
      'It has not read these, and they are held:',
      '- From a manager: Do this.',
      '- From the operator (files: 2): And that.',
    ].join('\n'),
  );
});

test('what does not fit is counted, and the report is never too long', () => {
  const all = [
    one('short'),
    one('x'.repeat(5000)),
    ...Array.from({ length: 99 }, () => one('y'.repeat(97))),
  ];
  const { status, next } = ownReportWords(held, { ...around, held: all });
  const lines = status.split('\n');
  expect(lines[3]).toBe('- From a manager: short');
  const shown = lines.filter((line) => line.startsWith('- From')).length;
  expect(lines.at(-1)).toBe(`- and ${String(all.length - shown)} more, in its queue`);
  expect(shown).toBeGreaterThan(20);
  const { length } = `${status}${String(next)}`;
  expect(length).toBeLessThanOrEqual(turnReport.most);
  expect(length).toBeGreaterThan(turnReport.most - 150);
});
