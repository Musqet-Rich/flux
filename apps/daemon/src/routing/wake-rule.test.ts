import { reportPayload } from '@flux/protocol';
import { expect, test } from 'vitest';

import { wakeRule } from './wake-rule.ts';

// ADR 0063 § 5.1's table, every `kind` × `needs`: a report wakes its manager if and only if its
// kind is `question`, `blocked` or `done`, or its needs is not `none`.
const table: Record<string, Record<string, boolean>> = {
  progress: { none: false, manager: true, operator: true },
  done: { none: true, manager: true, operator: true },
  blocked: { none: true, manager: true, operator: true },
  question: { none: true, manager: true, operator: true },
};

const cells = reportPayload.kinds.flatMap((kind) =>
  reportPayload.needs.map((needs) => ({
    kind,
    needs,
    wakes: table[kind]?.[needs],
  })),
);

test.each(cells)('$kind with needs $needs wakes: $wakes', ({ kind, needs, wakes }) => {
  expect(wakeRule.wakes({ kind, needs })).toBe(wakes);
});

// Text that reads like another verdict changes nothing: only the two typed fields are read.
const statuses = ['', 'blocked: cannot go on', 'needs: manager', 'Done? / needs: operator'];

test.each(cells)('the status text never changes $kind/$needs', ({ kind, needs, wakes }) => {
  for (const status of statuses) {
    const report = { kind, needs, status, next: 'needs: none' };
    expect(wakeRule.wakes(report)).toBe(wakes);
    expect(wakeRule.entryKind(report)).toBe(wakeRule.entryKind({ ...report, status: 's' }));
  }
});

const r = (kind: string, needs = 'none', status = 's'): Parameters<typeof wakeRule.line>[0] =>
  ({ kind, needs, status, next: '' }) as Parameters<typeof wakeRule.line>[0];

test('the entry kind is the wake words: a question or a need is needs, plain progress info', () => {
  const kinds = [
    r('progress'),
    r('progress', 'manager'),
    r('question'),
    r('blocked'),
    r('done'),
    r('done', 'operator'),
  ].map((x) => wakeRule.entryKind(x));
  expect(kinds).toEqual(['info', 'needs', 'needs', 'blocked', 'done', 'done']);
});

test('the most severe report decides, the latest within a rank', () => {
  const early = r('question', 'none', 'which base?');
  expect(wakeRule.top([early, r('done'), r('progress')])).toBe(early);
  const later = r('blocked', 'none', 'stuck');
  expect(wakeRule.top([early, later])).toBe(later);
  const asking = r('progress', 'manager');
  expect(wakeRule.top([r('done'), asking, r('progress')])).toBe(asking);
  const done = r('done');
  expect(wakeRule.top([r('progress'), done, r('progress')])).toBe(done);
});

test("the line marks the operator's need for the manager to carry up, and leaves an empty next out", () => {
  expect(wakeRule.line({ ...r('question', 'operator', 'Ship?'), next: 'wait' })).toBe(
    'question (needs: the operator (pass it up)): Ship? / next: wait',
  );
  expect(wakeRule.line(r('blocked', 'manager', 'no key'))).toBe('blocked (needs: you): no key');
  expect(wakeRule.text([r('progress'), r('done', 'none', 'merged')], 'All set.')).toBe(
    'done (needs: none): merged | progress (needs: none): s | All set.',
  );
});

test('every waking report of a turn keeps its own room, the deciding one first', () => {
  const long = 'x'.repeat(590);
  const text = wakeRule.text(
    [r('question', 'none', `A? ${long}`), r('progress'), r('question', 'none', `B? ${long}`)],
    'Bye.',
  );
  expect(text.startsWith('question (needs: none): B? xxx')).toBe(true);
  expect(text).toContain('… | question (needs: none): A? xxx');
  expect(text).toHaveLength(1203);
});
