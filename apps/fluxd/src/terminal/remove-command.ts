import type { News } from '../members/member-news.ts';
import type { Members } from '../members/members.ts';
import { NotStoredError } from '../members/not-stored-error.ts';
import type { Member } from '../members/standings.ts';
import { askOthers } from './ask-others.ts';
import { askYesNo } from './ask-yes-no.ts';
import { CommandFailedError } from './command-failed-error.ts';
import { memberText } from './member-text.ts';
import { presentMembers } from './present-members.ts';
import type { Terminal } from './terminal.ts';

export interface RemoveOptions {
  // This box.
  self: string;
  members: Members;
  // Sends `news.for(id)` to each connected member, at once.
  tell: (news: News) => void;
  now: () => number;
}

const refuseImpossible = (id: string, { self, members }: RemoveOptions): void => {
  if (id === self) {
    throw new CommandFailedError(
      'this box cannot remove itself. Do it at another full box, or in the app.',
    );
  }
  if (members.standing(id) === 'stranger') {
    throw new CommandFailedError(`there is no member ${id}. \`fluxd members\` shows all.`);
  }
};

// Makes a change and tells the others of it. Gives whether it is on the disk: a removal counts also
// if it is not, and the others have to hear of it all the same.
const write = (change: () => News, tell: (news: News) => void): boolean => {
  try {
    tell(change());
    return true;
  } catch (error) {
    if (!(error instanceof NotStoredError)) throw error;
    const { removals } = error;
    tell({ isEmpty: removals.length === 0, for: () => [...removals] });
    return false;
  }
};

// Those of the list that was shown who came only through what is removed now, one of these at least
// in this step. Nobody would serve them until somebody says "keep".
const toKeep = (
  shown: readonly Member[],
  gone: ReadonlySet<string>,
  members: Members,
): Member[] => {
  const seen = new Set(shown.map(({ id }) => id));
  return presentMembers(members).filter(
    ({ id, through }) =>
      seen.has(id) &&
      through.some((box) => gone.has(box)) &&
      through.every((box) => members.standing(box) === 'removed'),
  );
};

// The operator has decided. In one go, so nothing else happens in between.
const apply = (
  terminal: Terminal,
  { gone, shown }: { gone: ReadonlySet<string>; shown: readonly Member[] },
  { self, members, tell }: RemoveOptions,
): void => {
  const text = memberText(members, self);
  const names = (ids: Iterable<string>): string => [...ids].map((one) => text.name(one)).join(', ');
  const isRemoved = write(() => members.remove([...gone]), tell);
  const kept = toKeep(shown, gone, members);
  const isKept = write(() => members.keep(kept.map(({ id }) => id)), tell);
  terminal.say(`Removed: ${names(gone)}`);
  if (!isRemoved || !isKept) {
    // Each that is still to be kept, by one it came through.
    const again = new Set(isKept ? [] : kept.map(({ through: [box] }) => box));
    const first = [...gone][0] ?? '';
    const commands = [...again.add(first)].map((one) => `  fluxd members remove ${one}\n`);
    terminal.say(`\nMake room and run this again:\n\n${commands.join('')}`);
    throw new CommandFailedError(
      'the member list could not be stored. There may be no room on the disk. The removal counts until fluxd stops.',
    );
  }
  if (kept.length > 0) terminal.say(`Kept: ${names(kept.map(({ id }) => id))}`);
  const seen = new Set(shown.map((one) => one.id));
  if (presentMembers(members).some((one) => !seen.has(one.id)))
    terminal.say('Others have come meanwhile. `fluxd members` shows them.');
};

// `fluxd members remove <id>` (3-security, 3.3). It may be asked again about one that is removed
// already: what was not stored then is stored now, and what came through it can still be kept.
export const removeCommand = async (
  terminal: Terminal,
  id: string,
  options: RemoveOptions,
): Promise<void> => {
  const { self, members, now } = options;
  refuseImpossible(id, options);
  const text = memberText(members, self);
  const shown = presentMembers(members);
  const others = shown.filter((one) => one.id !== id && one.id !== self);
  const target = members.all().find((one) => one.id === id);
  terminal.say(
    `This one is to be removed:\n\n    ${target === undefined ? id : text.whole(target)}\n`,
  );
  if (!members.isFull(self)) {
    terminal.say('This is a limited box, so it counts here only. Remove it at a full box too.\n');
  }
  const also = await askOthers(
    terminal,
    others.map((one) => ({ id: one.id, heard: one.heard, text: text.whole(one) })),
    now(),
  );
  if (also === undefined) return;
  const gone = new Set([id, ...also]);
  // Not in the question, as they may be many.
  terminal.say(`\nTo be removed:\n${[...gone].map((one) => `    ${text.name(one)}\n`).join('')}`);
  if (!(await askYesNo(terminal, `Remove ${gone.size} for good? It cannot be undone.`))) {
    terminal.say('Nothing was removed.');
    return;
  }
  apply(terminal, { gone, shown }, options);
};
