import type { Reply } from '@flux/protocol';
import { reply } from '@flux/protocol';

import { isRecord } from '../line/is-record.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { Choice, NewFields } from '../new/new-fields.ts';
import { newFields } from '../new/new-fields.ts';

// What a person has written on a page that can go on to the next one.
export interface Written {
  drafts: AppParts['drafts'];
  fresh: Pick<NewFields, 'draft' | 'folder' | 'repo' | 'branch' | 'box' | 'choice' | 'under'>;
  changes: { instructions: Pick<AppParts['changes']['instructions'], 'kept' | 'type'> };
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isTextOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

const isChoice = (value: unknown): value is Choice =>
  isRecord(value) &&
  isTextOrNull(value['model']) &&
  isTextOrNull(value['effort']) &&
  (value['agent'] === undefined || isText(value['agent']));

const isDraft = (value: unknown): value is [session: string, text: string] =>
  Array.isArray(value) && value.length === 2 && value.every((one) => isText(one));

const isReplyTo = (value: unknown): value is [session: string, reply: Reply] =>
  Array.isArray(value) && value.length === 2 && isText(value[0]) && reply(value[1]);

const read = (text: string | undefined): Record<string, unknown> => {
  try {
    const all: unknown = JSON.parse(text ?? '');
    return isRecord(all) ? all : {};
  } catch {
    return {};
  }
};

const partOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

// As a text. A repo that was chosen is not in it, nor its branch: an address can hold a password.
const take = ({ drafts, fresh, changes }: Written): string => {
  const kept = changes.instructions.kept.now();
  return JSON.stringify({
    drafts: drafts.written(),
    replies: drafts.replies(),
    fresh: {
      draft: fresh.draft.now(),
      folder: fresh.folder.now(),
      box: fresh.box.now(),
      choice: fresh.choice.now(),
      under: fresh.under.now(),
    },
    instructions: kept && { text: kept.text, over: kept.over },
  });
};

// The page before was of another version, so each part is taken only if it makes sense here.
const put = (text: string | undefined, { drafts, fresh, changes }: Written): void => {
  const all = read(text);
  const list: unknown[] = Array.isArray(all['drafts']) ? all['drafts'] : [];
  for (const [session, draft] of list.filter((one) => isDraft(one))) drafts.of(session).set(draft);
  const replies: unknown[] = Array.isArray(all['replies']) ? all['replies'] : [];
  for (const [session, to] of replies.filter((one) => isReplyTo(one))) {
    drafts.replyOf(session).set(to);
  }
  const { draft, folder, box, choice, under } = partOf(all['fresh']);
  if (isText(draft)) fresh.draft.set(draft);
  if (isText(folder)) fresh.folder.set(folder);
  if (isText(box)) fresh.box.set(box);
  if (isChoice(choice)) fresh.choice.set(choice);
  if (isText(under)) fresh.under.set(under);
  const { text: typed, over } = partOf(all['instructions']);
  // An empty one is a text too: it takes all of them away.
  if (typeof typed === 'string' && isTextOrNull(over)) changes.instructions.type(typed, over);
};

// Whether there is anything to hand on.
const hasAny = ({ drafts, fresh, changes }: Written): boolean =>
  drafts.written().length + drafts.replies().length > 0 ||
  [fresh.draft, fresh.folder, fresh.box, fresh.under].some((one) => isText(one.now())) ||
  fresh.choice.now() !== newFields.byDefault ||
  changes.instructions.kept.now() !== null;

export const carryOver = { take, put, hasAny };
