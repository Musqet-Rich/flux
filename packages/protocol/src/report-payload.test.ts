import { expect, test } from 'vitest';

import { eventPayloads } from './event-payloads.ts';
import type { ReportFields } from './report-payload.ts';
import { reportPayload } from './report-payload.ts';

// The `report` event (ADR 0063 § 4): the box takes in every kind and every needs value and
// nothing else (`typed`); the wire guard reads them as strings, so a later value still syncs.

const report: ReportFields = {
  kind: 'progress',
  status: 'tests pass',
  needs: 'none',
  next: 'open the PR',
};

test.each(reportPayload.kinds)('takes in kind %s', (kind) => {
  expect(reportPayload.typed({ ...report, kind })).toBe(true);
});

test.each(reportPayload.needs)('takes in needs %s', (needs) => {
  expect(reportPayload.typed({ ...report, needs })).toBe(true);
});

test.each([
  [{ ...report, kind: 'info' }],
  [{ ...report, kind: 'Done' }],
  [{ ...report, needs: '' }],
])('refuses %j at the box, but a device still reads it', (value) => {
  expect(reportPayload.typed(value)).toBe(false);
  expect(eventPayloads.report(value)).toBe(true);
});

test.each([
  [{ ...report, status: undefined }],
  [{ ...report, next: 3 }],
  [{ ...report, kind: undefined }],
  [{ ...report, needs: 1 }],
  [null],
  ['report'],
])('rejects %j everywhere', (value) => {
  expect(eventPayloads.report(value)).toBe(false);
  expect(reportPayload.typed(value)).toBe(false);
});

test('an empty status or next is still a report on the wire: the text is never parsed', () => {
  expect(eventPayloads.report({ ...report, status: '', next: '' })).toBe(true);
});
