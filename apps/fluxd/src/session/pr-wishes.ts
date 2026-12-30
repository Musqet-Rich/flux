import { pullRequestId } from '../pull-requests/pull-request-id.ts';

export interface PrWishes {
  readonly id: string;
  readonly does: 'wait' | 'stop' | 'look';
  readonly commit: string | null;
  readonly check: string | null;
}

const badPr =
  'The pull request could not be read. Give its address on GitHub, or a name such as team/web#12. Its number alone is enough only if this session works in that repo.';
const badCommit =
  'The commit could not be read. Give at least the first 7 characters of its id, as `git rev-parse HEAD` says it.';
const badCheck =
  'The check could not be read. Give its name as GitHub shows it, in at most 300 characters, or leave it out.';
const badSwitch = '"stop" and "look" are true or left out.';
const notBoth = 'Say "stop" or "look", not both.';
const onlyToWait = 'A commit or a check is only for a wait. Leave them out with "stop" and "look".';

const isLeftOut = (value: unknown): value is null | undefined => (value ?? null) === null;
const isCommit = (value: unknown): value is string =>
  typeof value === 'string' && /^[\da-f]{7,64}$/iu.test(value);
const isCheck = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= 300;
const isSwitch = (value: unknown): boolean => isLeftOut(value) || typeof value === 'boolean';

const doesOf = (stop: unknown, look: unknown): PrWishes['does'] => {
  if (stop === true) return 'stop';
  return look === true ? 'look' : 'wait';
};

// What an agent asks of a pull request. A text says what is wrong with it, without repeating it. `repo`:
// the name of the one that its session works in.
export const prWishes = (
  { pr, commit, check, stop, look }: Readonly<Record<string, unknown>>,
  repo: string | undefined,
): PrWishes | string => {
  const text = typeof pr === 'number' ? String(pr) : pr;
  const id = typeof text === 'string' ? pullRequestId.named(text.trim(), repo) : undefined;
  if (id === undefined) return badPr;
  if (!isSwitch(stop) || !isSwitch(look)) return badSwitch;
  if (stop === true && look === true) return notBoth;
  const does = doesOf(stop, look);
  if (does !== 'wait' && !(isLeftOut(commit) && isLeftOut(check))) return onlyToWait;
  if (!isLeftOut(commit) && !isCommit(commit)) return badCommit;
  if (!isLeftOut(check) && !isCheck(check)) return badCheck;
  return { id, does, commit: commit ?? null, check: check?.trim() ?? null };
};
