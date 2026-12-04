import { expect, test } from 'vitest';

import { parseReport } from './parse-report.ts';

test.each([
  ['status: merged / needs: none / next: idle', 'merged', 'none', 'idle', true],
  ['Status: merged / Needs: None / Next: idle', 'merged', 'None', 'idle', true],
  ['NEEDS: none / NEXT: idle / STATUS: merged', 'merged', 'none', 'idle', true],
  ['status: merged\nneeds: none\nnext: idle', 'merged', 'none', 'idle', true],
  ['status: merged /\nneeds: none /\r\nnext: idle', 'merged', 'none', 'idle', true],
  ['  status:merged/ needs: none / next:idle  ', 'merged', 'none', 'idle', true],
  ['status: PR open / needs: pick A or B? / next: wait', 'PR open', 'pick A or B?', 'wait', false],
  // A slash or a key-like word inside a value stays in the value.
  ['status: a / b done / needs: none / next: c/d', 'a / b done', 'none', 'c/d', true],
  ['status: see needs: below / needs: none / next: x', 'see needs: below', 'none', 'x', true],
  ['status: x / needs: none yet / next: y', 'x', 'none yet', 'y', false],
  ['status: x / needs: none. / next: y', 'x', 'none.', 'y', false],
  ['status: x / needs: review\nthe diff / next: y', 'x', 'review\nthe diff', 'y', false],
  ['status: x\n/ needs: none\n/ next: check src/', 'x', 'none', 'check src/', true],
] as const)('%j parses', (summary, status, needs, next, needsNone) => {
  expect(parseReport(summary)).toEqual({ status, needs, next, needsNone });
});

test.each([
  [''],
  ['all done, nothing needed'],
  ['status: merged / needs: none'],
  ['status: merged / next: idle'],
  ['Report: status: merged / needs: none / next: idle'],
  ['status: merged / needs: none / needs: x / next: idle'],
  ['status: merged / needs: / next: idle'],
  ['status: merged / needs: none / next:'],
  ['status: merged, needs: none, next: idle'],
])('%j is unparseable', (summary) => {
  expect(parseReport(summary)).toBeNull();
});
