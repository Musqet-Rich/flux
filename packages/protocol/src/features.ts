import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// The two gates for what an older box must not misread (2-messages-versions, 2.6). Both are in
// 3.0, because a box that did not look at them now could not be told to later.

const requiredPrefix = 'required/';

// What a box can do: a list of names.
const isFeatures: Guard<string[]> = guards.isList(guards.isText(64));

// Gate 1: whether a box has everything that a command `needs`. If not, the command is refused as
// `unsupported`. `needs` that cannot be read is something this box lacks as well: refused, so that
// whoever asked is told and does not wait. Left out or `null` is nothing.
const meets = (needs: unknown, have: readonly string[]): boolean =>
  needs === undefined ||
  needs === null ||
  (Array.isArray(needs) && needs.every((name) => have.some((one) => one === name)));

const requiredSetting = (feature: string): string => requiredPrefix + feature;

// Gate 2: the feature that a setting in force requires of every box, if it does. Only yes counts.
// A box that lacks one runs no sessions, so any name behind the prefix counts, even an odd one.
const requiredBy = (setting: string, value: unknown): string | undefined =>
  setting.startsWith(requiredPrefix) && value === true
    ? setting.slice(requiredPrefix.length)
    : undefined;

export const features: {
  isFeatures: typeof isFeatures;
  meets: typeof meets;
  requiredSetting: typeof requiredSetting;
  requiredBy: typeof requiredBy;
} = { isFeatures, meets, requiredSetting, requiredBy };
