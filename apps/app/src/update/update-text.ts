import type { BoxUpdate } from '@flux/protocol';

import { reasonOf } from '../chat/reason-of.ts';
import { unturned } from '../chat/unturned.ts';
import type { ListedCommand } from '../connection/commander.ts';
import { memberRows } from '../page/member-rows.ts';
import { versionOrder } from './version-order.ts';

export interface UpdateNow {
  // What the box said last of its updates, and when. Missing if it has said nothing.
  update: BoxUpdate | undefined;
  time: number;
  // The version that runs there, if that is known.
  running: string | undefined;
  isAwake: boolean;
  // The last command for it from here that is not done.
  asked: ListedCommand | undefined;
  now: number;
}

const minute = 60_000;
const day = 24 * 60 * minute;
// A restart takes seconds. After this somebody has to look.
const longRestart = 2 * minute;

const underWay: ReadonlySet<BoxUpdate['state']> = new Set([
  'looking',
  'loading',
  'waiting',
  'restarting',
]);

const isUnderWay = ({ update }: Pick<UpdateNow, 'update'>): boolean =>
  update !== undefined && underWay.has(update.state);

const isNewer = (version: string, running: string | undefined): boolean =>
  running === undefined || versionOrder.isNewer(version, running);

// The version that this box could go on to, if it has found one and nothing is under way.
const offered = ({
  update,
  running,
}: Pick<UpdateNow, 'update' | 'running'>): string | undefined => {
  const version = update?.version ?? undefined;
  const isKnown = update?.state === 'found' || update?.state === 'failed';
  return isKnown && version !== undefined && isNewer(version, running) ? version : undefined;
};

const checkedText = ({ update, now }: UpdateNow): string => {
  const checkedAt = update?.checkedAt ?? undefined;
  return checkedAt === undefined
    ? 'It has not heard yet which versions there are.'
    : `Last looked ${memberRows.agoText(checkedAt, now)}.`;
};

const latestText = (until: number | null | undefined, now: number): string => {
  if (typeof until !== 'number') return '';
  // The clock here can be half a minute behind.
  const left = Math.round((until - now) / minute);
  return left <= 1
    ? ' It goes ahead by itself in a minute at the latest.'
    : ` It goes ahead by itself in ${String(left)} minutes at the latest.`;
};

// How it stands. Of one that failed the sentence is that of its box, but for marks that turn it round.
const stateText = (now: UpdateNow): string | undefined => {
  const { update, running, time } = now;
  if (update === undefined) return undefined;
  const version = update.version ?? undefined;
  const named = version === undefined ? 'The new version' : `Version ${version}`;
  switch (update.state) {
    case 'looking':
      return 'It looks for a newer version.';
    case 'loading':
      return `${named} is being downloaded and checked. All goes on meanwhile.`;
    case 'waiting':
      return `${named} is ready. It waits for what runs, and no new turn begins.${latestText(update.until, now.now)}`;
    case 'restarting':
      return `It changes to ${version === undefined ? 'the new version' : `version ${version}`}. It is away for a moment, and comes back by itself.`;
    case 'updated':
      // Somebody may have gone back, or on, without a word of it from the box.
      return version === undefined || running === undefined || version === running
        ? `${named} is in force, ${memberRows.agoText(time, now.now)}.`
        : `It went on to version ${version}, and runs version ${running} now.`;
    case 'taken_back':
      return `It ran ${version === undefined ? 'a later version' : `version ${version}`}, and somebody took it back, ${memberRows.agoText(time, now.now)}.`;
    case 'placed':
      return `${named} is there, and runs once somebody starts fluxd again on that computer.`;
    case 'newest':
      return 'There is nothing newer.';
    case 'found':
      if (version === undefined || !isNewer(version, running)) return 'There is nothing newer.';
      return update.takenBack === true
        ? `This box was taken back from version ${version}. It goes there again only if you ask for it.`
        : `${named} is there.`;
    case 'failed':
      return unturned(
        update.why ?? 'It did not work, and the box goes on with the version it had.',
      );
    default:
      return update.state satisfies never;
  }
};

// Beside what is said of a version that it ran before. With `found` that is all there is to say.
const backText = ({ update, running }: UpdateNow): string | undefined =>
  update?.takenBack === true && update.state !== 'found' && update.version !== running
    ? 'This box was taken back from that version before.'
    : undefined;

const anew =
  'install Flux anew there, with the command of its guide. Your sessions and settings stay';

// For a box that cannot tell by itself that waiting will not help any more.
const adviceText = (now: UpdateNow): string | undefined => {
  const { update, time, isAwake } = now;
  if (update === undefined) return undefined;
  const { state, version, checkedAt, passedOver } = update;
  if (isUnderWay(now)) {
    if (isAwake) return undefined;
    return state === 'restarting' && now.now - time > longRestart
      ? 'It has not come back yet. Run fluxd service status on that computer.'
      : `Last heard of it ${memberRows.agoText(time, now.now)}, so it may be further by now.`;
  }
  if (passedOver === true) {
    // Of a look that found nothing else, `why` has said that already.
    const isSaid = state === 'failed' && typeof version !== 'string';
    const leftOut = isSaid ? '' : 'Something that calls itself newer still was left out. ';
    return `${leftOut}Either it is no release of Flux, or this version is too old to know how new ones are signed. If this is still so in a day, ${anew}.`;
  }
  if (state !== 'failed') return undefined;
  // There is one to go on to. How often that has failed already nobody here knows.
  if (offered(now) !== undefined) return `If it fails again in a day, ${anew}.`;
  const isSilent = typeof checkedAt !== 'number' || now.now - checkedAt > day;
  if (typeof version === 'string' || !isSilent) return undefined;
  const since =
    typeof checkedAt === 'number'
      ? `It last heard which versions there are ${memberRows.agoText(checkedAt, now.now)}.`
      : 'It has never heard which versions there are.';
  return `${since} See whether that computer reaches github.com. If it does, ${anew}.`;
};

// With `unsupported` the command for its terminal is there.
const silent: ReadonlySet<string> = new Set(['under_way', 'not_updated', 'unsupported']);

// What became of what was asked from here, as long as the box does not say it itself.
const askedText = ({ asked, isAwake }: UpdateNow): string | undefined => {
  if (asked === undefined) return undefined;
  const { state } = asked;
  switch (state.state) {
    case 'sending':
      return 'It is asked as soon as one of your boxes can be reached.';
    case 'accepted':
      return isAwake ? 'It was asked.' : 'It begins once this box is awake.';
    case 'refused':
    case 'failed':
      if (silent.has(state.code)) return undefined;
      return state.code === 'not_allowed'
        ? 'This box does not let you update it.'
        : `Not done: ${reasonOf(state.code)}.`;
    case 'no_answer':
      return `Not done: ${reasonOf('no_answer')}.`;
    case 'started':
    case 'done':
      return undefined;
    default:
      return state satisfies never;
  }
};

const codeOf = ({ asked }: Pick<UpdateNow, 'asked'>): string | undefined =>
  asked && 'code' in asked.state ? asked.state.code : undefined;

// Whether it looks by itself once somebody opens it. The box has not looked, or tried to, for a day.
const isStale = ({ update, time, now }: UpdateNow): boolean =>
  update === undefined || now - Math.max(time, update.checkedAt ?? 0) > day;

// Once it has started, its box says how it goes.
const isAsked = ({ asked }: Pick<UpdateNow, 'asked'>): boolean =>
  asked?.state.state === 'sending' || asked?.state.state === 'accepted';

export const updateText = {
  isUnderWay,
  isAsked,
  isStale,
  offered,
  checkedText,
  stateText,
  backText,
  adviceText,
  askedText,
  codeOf,
};
