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

// Writes each change and tells the others of it. Gives whether all are on the disk: a removal
// counts also if it is not, and the others have to hear of it all the same.
const writeAll = (changes: readonly (() => News)[], tell: (news: News) => void): boolean => {
  let isStored = true;
  for (const change of changes) {
    try {
      tell(change());
    } catch (error) {
      if (!(error instanceof NotStoredError)) throw error;
      isStored = false;
      const { removals } = error;
      tell({ isEmpty: removals.length === 0, for: () => [...removals] });
    }
  }
  return isStored;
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
  const isRemoved = writeAll(
    [...gone].map((one) => () => members.remove(one)),
    tell,
  );
  const kept = toKeep(shown, gone, members);
  const isKept = writeAll(
    kept.map(
      ({ id }) =>
        () =>
          members.keep(id),
    ),
    tell,
  );
  terminal.say(`Removed: ${names(gone)}`);
  if (!isRemoved || !isKept) {
    // Each that is still to be kept, by one it came through.
    const again = new Set(isKept ? [] : kept.map(({ through: [box] }) => box));
    throw new CommandFailedError(
      `the member list could not be stored. There may be no room on the disk. The removal counts until fluxd stops. Make room and run this again: ${[...again.add([...gone][0])].map((one) => `fluxd members remove ${one}`).join(', then ')}`,
    );
  }
  if (kept.length > 0) terminal.say(`Kept: ${names(kept.map(({ id }) => id))}`);
  const more = presentMembers(members).filter((one) => !shown.some((old) => old.id === one.id));
  if (more.length > 0) terminal.say('Others have come meanwhile. `fluxd members` shows them.');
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
    `To be removed for good:\n\n    ${target === undefined ? id : text.whole(target)}\n`,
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
  const names = [...gone].map((one) => text.name(one)).join(', ');
  if (!(await askYesNo(terminal, `Remove ${names}? It cannot be undone.`))) {
    terminal.say('Nothing was removed.');
    return;
  }
  apply(terminal, { gone, shown }, options);
};
