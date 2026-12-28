import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// The two gates for what an older box must not misread (2-messages-versions, 2.6). Both are in
// 3.0, because a box that did not look at them now could not be told to later.

const requiredPrefix = 'required/';

// A list of names. In a command, `needs` that is anything else makes the whole command senseless,
// so it is not acted on.
const isFeatures: Guard<string[]> = guards.isList(guards.isText(64));

// Gate 1: what a command relies on and this box lacks. Not empty means refused as `unsupported`.
const missing = (needs: readonly string[], have: readonly string[]): string[] =>
  needs.filter((name) => !have.includes(name));

const requiredSetting = (feature: string): string => requiredPrefix + feature;

// Gate 2: the feature that a setting in force requires of every box, if it does. Only yes counts.
// A box that lacks one runs no sessions, so any name behind the prefix counts, even an odd one.
const requiredBy = (setting: string, value: unknown): string | undefined =>
  setting.startsWith(requiredPrefix) && value === true
    ? setting.slice(requiredPrefix.length)
    : undefined;

export const features: {
  isFeatures: typeof isFeatures;
  missing: typeof missing;
  requiredSetting: typeof requiredSetting;
  requiredBy: typeof requiredBy;
} = { isFeatures, missing, requiredSetting, requiredBy };
