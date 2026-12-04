import { expect, test } from 'vitest';

import { heldBatch } from './held-batch.ts';

// ADR 0042 § 20: the held writes go out as one turn, in arrival order with the operator's last.

const file = (id: string) => ({
  id,
  name: `${id}.png`,
  mime: 'image/png',
  size: 1,
  path: `/f/${id}`,
});

const operator = { kind: 'operator' } as const;

test("the operator's writes go last, files are the union, and the turn is theirs", () => {
  const out = heldBatch.batch([
    { seq: 1, sender: operator, kind: 'write', prompt: 'stop', files: [file('a')] },
    {
      seq: 2,
      sender: { kind: 'manager', manager: 'm1' },
      kind: 'write',
      prompt: 'next',
      files: [file('a'), file('b')],
    },
    { seq: 3, sender: operator, kind: 'write', prompt: 'then this', files: [] },
  ]);
  expect(out.prompt).toBe('next\n\nstop\n\nthen this');
  expect(out.files.map((f) => f.id)).toEqual(['a', 'b']);
  expect(out.from).toBe('operator');
  expect(out.senders).toEqual([{ manager: 'm1' }, 'operator', 'operator']);
  // Each write's seq, in the batch's order, for its turn's `turn.started` (ADR 0042 § 4).
  expect(out.seqs).toEqual([2, 1, 3]);
});

test("a batch of managers' writes is the last manager's turn", () => {
  const out = heldBatch.batch([
    { seq: 1, sender: { kind: 'other' }, kind: 'write', prompt: 'x', files: [] },
    { seq: 2, sender: { kind: 'manager', manager: 'm2' }, kind: 'write', prompt: 'y', files: [] },
  ]);
  expect(out.from).toEqual({ manager: 'm2' });
  expect(heldBatch.batch([]).from).toBe('other');
  expect(heldBatch.fromOf({ kind: 'other' })).toBe('other');
});
