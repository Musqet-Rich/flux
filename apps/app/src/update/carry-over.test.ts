import { expect, test } from 'vitest';

import { drafts } from '../chat/drafts.ts';
import { watched } from '../connection/watched.ts';
import { newFields } from '../new/new-fields.ts';
import type { Starting } from '../new/new-session.ts';
import { instructionsDraft } from '../page/instructions-draft.ts';
import type { Written } from './carry-over.ts';
import { carryOver } from './carry-over.ts';

const page = (): Written => ({
  drafts: drafts(),
  fresh: { ...newFields.make(), starting: watched<Starting>({ is: 'nothing' }) },
  changes: { instructions: instructionsDraft() },
});

test('what is written on one page is there on the next', () => {
  const [before, after] = [page(), page()];
  before.drafts.of('box-one').set('half a <b>thought</b>\n');
  before.drafts.of('box-two').set('');
  before.fresh.draft.set('a new one');
  before.fresh.folder.set('/data/work');
  before.fresh.box.set('box');
  before.fresh.choice.set({ agent: 'other', model: 'large', effort: null });
  before.fresh.under.set('box-one');
  before.changes.instructions.type('Be brief.', 'Be');
  carryOver.put(carryOver.take(before), after);
  expect(after.drafts.written()).toEqual([['box-one', 'half a <b>thought</b>\n']]);
  expect(after.fresh.draft.now()).toBe('a new one');
  expect(after.fresh.folder.now()).toBe('/data/work');
  expect(after.fresh.box.now()).toBe('box');
  expect(after.fresh.choice.now()).toEqual({ agent: 'other', model: 'large', effort: null });
  expect(after.fresh.under.now()).toBe('box-one');
  expect(after.changes.instructions.kept.now()).toEqual({
    text: 'Be brief.',
    over: 'Be',
    before: 'Be',
  });
});

const reply = {
  entry: { log: 'box-box-box-box-box-01.run1', seq: 7 },
  from: 'agent',
  text: 'Done',
};

test('what the next message answers is there on the next page, without a word written', () => {
  const [before, after] = [page(), page()];
  before.drafts.replyOf('box-one').set(reply);
  expect(carryOver.hasAny(before)).toBe(true);
  carryOver.put(carryOver.take(before), after);
  expect(after.drafts.replies()).toEqual([['box-one', reply]]);
  expect(after.drafts.asChosen(reply.entry)).toEqual(reply);
});

test('an answer that makes no sense is left out, and the others are not', () => {
  const after = page();
  const bad = [7, ['a'], ['a', 1], [1, reply], ['a', { entry: { log: 'x' } }], ['a', reply, 1]];
  carryOver.put(JSON.stringify({ replies: [...bad, ['b', reply]] }), after);
  expect(after.drafts.replies()).toEqual([['b', reply]]);
  carryOver.put('{"replies":{}}', after);
  expect(after.drafts.replies()).toHaveLength(1);
});

test('what was written for another network is not taken, and for which an older page does not say', () => {
  const before = { ...page(), self: 'one' };
  before.fresh.draft.set('a new one');
  const text = carryOver.take(before);
  const [same, other, older] = [{ ...page(), self: 'one' }, { ...page(), self: 'two' }, page()];
  carryOver.put(text, same);
  carryOver.put(text, other);
  expect(same.fresh.draft.now()).toBe('a new one');
  expect(other.fresh.draft.now()).toBe('');
  older.fresh.draft.set('from before');
  carryOver.put(carryOver.take(older), other);
  expect(other.fresh.draft.now()).toBe('from before');
});

test('a choice with nothing in it, as an older page wrote it, is none', () => {
  const after = page();
  carryOver.put('{"fresh":{"choice":{"model":null,"effort":null}}}', after);
  expect(carryOver.hasAny(after)).toBe(false);
  carryOver.put('{"fresh":{"choice":{"agent":"other","model":null,"effort":null}}}', after);
  expect(after.fresh.choice.now()).toMatchObject({ agent: 'other' });
});

test('instructions that were emptied are empty on the next page too', () => {
  const [before, after] = [page(), page()];
  before.changes.instructions.type('', 'Be');
  carryOver.put(carryOver.take(before), after);
  expect(after.changes.instructions.kept.now()).toMatchObject({ text: '', over: 'Be' });
});

test('whether there is anything to hand on', () => {
  expect(carryOver.hasAny(page())).toBe(false);
  const all = Array.from({ length: 6 }, page);
  all[0]?.drafts.of('box-one').set('a');
  all[1]?.fresh.draft.set('a');
  all[2]?.fresh.folder.set('/data');
  all[3]?.fresh.box.set('box');
  all[4]?.fresh.choice.set({ model: 'large', effort: null });
  all[5]?.changes.instructions.type('', 'Be');
  expect(all.map((one) => carryOver.hasAny(one))).toEqual(all.map(() => true));
});

test('with nothing written nothing is put anywhere', () => {
  const after = page();
  carryOver.put(carryOver.take(page()), after);
  expect(after.drafts.written()).toEqual([]);
  expect(after.fresh.box.now()).toBeNull();
  expect(after.changes.instructions.kept.now()).toBeNull();
});

test('the address of a repo is never in it, as it can hold a password', () => {
  const before = page();
  before.fresh.repo.set({ is: 'address', text: 'https://me:word@example.com/team/web' });
  before.fresh.branch.set('https://me:word@example.com/team/web');
  expect(carryOver.take(before)).not.toContain('word');
});

test.each([
  undefined,
  '',
  '{',
  'null',
  '7',
  '[]',
  '{"drafts":7,"fresh":[],"instructions":"a"}',
  '{"drafts":[7,["a"],["a",1]],"fresh":{"draft":1,"box":{},"choice":{"model":1}}}',
  '{"fresh":null,"instructions":{"text":1,"over":2}}',
])('what makes no sense is left out: %s', (text) => {
  const after = page();
  carryOver.put(text, after);
  expect(after.drafts.written()).toEqual([]);
  expect(after.fresh.draft.now()).toBe('');
  expect(after.fresh.box.now()).toBeNull();
  expect(after.fresh.choice.now()).toBe(newFields.byDefault);
  expect(after.changes.instructions.kept.now()).toBeNull();
});

test('one part that makes no sense does not take the others with it', () => {
  const after = page();
  carryOver.put('{"drafts":[["a","kept"],7],"fresh":{"draft":1,"folder":"/x"}}', after);
  expect(after.drafts.written()).toEqual([['a', 'kept']]);
  expect(after.fresh.folder.now()).toBe('/x');
});
