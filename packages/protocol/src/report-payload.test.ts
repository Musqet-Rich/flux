import { expect, test } from 'vitest';

import { eventPayloads } from './event-payloads.ts';
import type { ReportPayload } from './report-payload.ts';
import { reportPayload } from './report-payload.ts';

// The `report` event (ADR 0063 § 4): every kind and every needs value passes, nothing else does.

const report: ReportPayload = {
  kind: 'progress',
  status: 'tests pass',
  needs: 'none',
  next: 'open the PR',
};

test.each(reportPayload.kinds)('accepts kind %s', (kind) => {
  expect(eventPayloads.report({ ...report, kind })).toBe(true);
});

test.each(reportPayload.needs)('accepts needs %s', (needs) => {
  expect(eventPayloads.report({ ...report, needs })).toBe(true);
});

test.each([
  [{ ...report, kind: 'info' }],
  [{ ...report, kind: 'Done' }],
  [{ ...report, needs: 'nobody' }],
  [{ ...report, needs: '' }],
  [{ ...report, status: undefined }],
  [{ ...report, next: 3 }],
  [{ ...report, kind: undefined }],
  [null],
  ['report'],
])('rejects %j', (value) => {
  expect(eventPayloads.report(value)).toBe(false);
});

test('an empty status or next is still a report: the text is for a person, never parsed', () => {
  expect(eventPayloads.report({ ...report, status: '', next: '' })).toBe(true);
});
