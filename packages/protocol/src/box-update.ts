import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// How the update of a box goes, or how the last one went (2-messages-versions, 3.4). A value of that box, so
// it is known of one that sleeps, and outlives the restart that the update brings. As in `network-bodies`, a
// field with `null` in its type may be missing too.
export interface BoxUpdate {
  // - `looking`, `loading`: all goes on meanwhile.
  // - `waiting`: for what runs. No new turn begins.
  // - `restarting`: the new version is in force, and fluxd starts again with it.
  // - `newest`: there was nothing newer.
  // - `found`: there is something newer, and nobody asked to go on to it.
  // - `updated`: it runs `version` since then.
  // - `placed`: `version` runs once somebody starts fluxd again, as it is not run as a service.
  // - `taken_back`: it ran `version`, and somebody took it back to the one before.
  // - `failed`: it goes on with the version it had, and `why` says why.
  state:
    | 'looking'
    | 'loading'
    | 'waiting'
    | 'restarting'
    | 'newest'
    | 'found'
    | 'updated'
    | 'placed'
    | 'taken_back'
    | 'failed';
  // The one that it is about.
  version?: string | null | undefined;
  // When it last heard which releases there are.
  checkedAt?: number | null | undefined;
  // Something that calls itself newer still was passed over, as it is not signed as a release is. Which one it
  // says it is, nobody has signed. Also with `failed`, if there was no other one to take.
  passedOver?: boolean | null | undefined;
  // This box ran `version` before, and somebody took it back. It is taken again only if a person asks for it.
  takenBack?: boolean | null | undefined;
  // Only with `waiting`: the sessions that it waits for, and when it goes ahead without them.
  sessions?: string[] | null | undefined;
  until?: number | null | undefined;
  // Whole sentences for the person.
  why?: string | null | undefined;
}

const { isShape, isOneOf, isMaybe, isList, isText, isBoolean } = guards;

export const boxUpdate: Guard<BoxUpdate> = isShape<BoxUpdate>({
  state: isOneOf([
    'looking',
    'loading',
    'waiting',
    'restarting',
    'newest',
    'found',
    'updated',
    'placed',
    'taken_back',
    'failed',
  ]),
  version: isMaybe(isText(64)),
  checkedAt: isMaybe(fields.isTime),
  passedOver: isMaybe(isBoolean),
  takenBack: isMaybe(isBoolean),
  sessions: isMaybe(isList(ids.isSession)),
  until: isMaybe(fields.isTime),
  why: isMaybe(isText(2000)),
});
