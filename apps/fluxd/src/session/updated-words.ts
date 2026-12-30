import type { CommandResult, SessionRow } from '@flux/protocol';
import { commands } from '@flux/protocol';

import { team } from '../team/team.ts';
import { whoSettled } from '../team/who-settled.ts';
import { quotedName } from './quoted-name.ts';
import { quotedTitle } from './quoted-title.ts';
import type { UpdateWishes } from './update-wishes.ts';

type Asked = Pick<UpdateWishes, 'title' | 'closed'>;

// A session as it stood before, and as it stands now.
interface Rows {
  readonly before: SessionRow;
  readonly now: SessionRow | undefined;
  // Whether the operator stopped it, and nobody has had it go on since.
  readonly isStopped: boolean;
}

const byWhom = (row: SessionRow): string =>
  whoSettled(row) === 'operator' ? ' by the operator' : '';

const worktreeWords = ({ state }: SessionRow, { answer }: CommandResult): string => {
  const worktree = commands.isAnswer('session.update', answer) ? answer.worktree : undefined;
  if (!worktree) return '';
  if (worktree.removed)
    return ' Its worktree was removed, with all in it that git ignores, and its branch stays in the repo.';
  const { folder } = state ?? {};
  const where = typeof folder === 'string' ? ` at ${quotedName(folder)}` : '';
  return ` Its worktree stays${where}: ${worktree.why ?? 'this box did not say why.'}`;
};

// So that nobody closes it without having seen that.
const wrongWords = (now: SessionRow | undefined): string => {
  const { run, why } = now?.state ?? {};
  if (run !== 'needs_you' || (why !== 'failed' && why !== 'cut')) return '';
  const what = why === 'failed' ? 'failed' : 'was cut off';
  return ` Its last turn ${what}, so its work may not be whole: look with flux_read.`;
};

const closedWords = ({ before, now }: Rows, result: CommandResult): string => {
  if (whoSettled(before) !== undefined) return `It was closed already${byWhom(before)}.`;
  const isBack = now !== undefined && team.isOpen(now);
  const is = isBack
    ? 'It was closed, and somebody has brought it back since.'
    : 'It is closed, and what it had left running was ended.';
  return `${is}${wrongWords(now)}${worktreeWords(before, result)}`;
};

// What the operator closed or stopped is not to be started again on the manager's own judgement.
const openWords = ({ before, isStopped }: Rows): string => {
  const by = whoSettled(before);
  if (by === undefined) return 'It was open already.';
  if (by !== 'operator' && !isStopped) {
    return 'It is open again. It does nothing until it gets an order: give it one with flux_send.';
  }
  const what = by === 'operator' ? 'closed' : 'stopped';
  return `It is open again, and does nothing by itself. The operator had ${what} it, so give it an order only if they asked for that.`;
};

// What was done.
const done = (rows: Rows, { title, closed }: Asked, result: CommandResult): string =>
  [
    ...(title === undefined ? [] : [`Its title is now${quotedTitle(title, ' ')}.`]),
    ...(closed === undefined ? [] : [closed ? closedWords(rows, result) : openWords(rows)]),
  ].join(' ');

// What was not done, if something else was.
const left = ({ title, closed }: Asked): string => {
  const place = closed === true ? 'closed' : 'opened';
  const names = [
    ...(closed === undefined ? [] : [place]),
    ...(title === undefined ? [] : ['renamed']),
  ];
  return `It was not ${names.join(' or ')}.`;
};

export const updatedWords = { done, left };
