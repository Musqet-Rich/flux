import type { Answer, Question, Who } from '../connection/seam.ts';
import { isRecord } from './is-record.ts';
import type { Kept, Vouch } from './kept-home.ts';
import { memberQuestions } from './member-questions.ts';
import type { HeldRecord, Vouched } from './member-words.ts';
import { memberWords } from './member-words.ts';

// What the operator has answered on this app, and the records that it writes (3-security, 2.4).

const remove = (id: string, time: number): string => JSON.stringify({ kind: 'remove', id, time });

// The member stays, added anew through the box `through`. The type is the text of its first record,
// also if it is one that this app does not know. Nothing if there is no record of it.
const keep = (
  held: readonly HeldRecord[],
  vouched: Vouched,
  { id, through, time }: { id: string; through: string; time: number },
): string | undefined => {
  const all = memberWords
    .believed(memberWords.read(held), vouched)
    .flatMap(({ record, text }) =>
      record.kind === 'add' && record.id === id ? [{ record, text }] : [],
    );
  const [first] = all;
  if (first === undefined) return undefined;
  const fields: unknown = JSON.parse(first.text);
  if (!isRecord(fields)) return undefined;
  const newest = all.reduce((a, b) => (b.record.time > a.record.time ? b : a));
  const { key } = first.record;
  const { name } = newest.record;
  return JSON.stringify({ kind: 'add', id, type: fields['type'], key, time, through, name });
};

const vouchedOf = ({ box, vouched = [] }: Kept, self: string): Vouched => ({
  self,
  paired: box.id,
  kept: vouched.map(({ id }) => id),
});

const written = (kept: Kept, self: string, text: string): Kept => ({
  ...kept,
  records: [...kept.records, { text, by: [self] }],
});

const vouch = (kept: Kept, one: Vouch): Kept => ({
  ...kept,
  vouched: [...(kept.vouched ?? []).filter(({ id }) => id !== one.id), one],
});

const answered = (kept: Kept, self: string, { is, member }: Answer, time: number): Kept =>
  is === 'remove' ? written(kept, self, remove(member, time)) : vouch(kept, { id: member });

// Those that are to be kept, and for which no box has written that down yet.
const waiting = ({ vouched = [] }: Kept): string[] =>
  vouched.flatMap(({ id, through }) => (through === undefined ? [id] : []));

// Writes that down through this box, if the operator has vouched for it itself.
const keptThrough = (kept: Kept, self: string, through: string, time: number): Kept => {
  const vouched = vouchedOf(kept, self);
  if (!memberWords.isVouchedFor(vouched, through)) return kept;
  return waiting(kept).reduce((now, id) => {
    const text = keep(now.records, vouched, { id, through, time });
    if (id === through || text === undefined) return now;
    return vouch(written(now, self, text), { id, through });
  }, kept);
};

// Says of each box whether it can be given work. While boxes say of each other that they were removed, only
// one for which the operator has vouched: another may be there by the one that was removed.
const mayWork = (kept: Kept, self: string): ((box: string) => boolean) => {
  const vouched = vouchedOf(kept, self);
  const isOpen = memberQuestions.isOpen(kept.records, vouched);
  return (box) => !isOpen || memberWords.isVouchedFor(vouched, box);
};

const questions = (kept: Kept, self: string): Question[] =>
  memberQuestions.open(kept.records, vouchedOf(kept, self), waiting(kept));

const whoIs = (kept: Kept, self: string, id: string): Who =>
  memberQuestions.whoIs(kept.records, vouchedOf(kept, self), id);

export const operatorWords: {
  vouchedOf: typeof vouchedOf;
  answered: typeof answered;
  keptThrough: typeof keptThrough;
  mayWork: typeof mayWork;
  questions: typeof questions;
  whoIs: typeof whoIs;
} = { vouchedOf, answered, keptThrough, mayWork, questions, whoIs };
