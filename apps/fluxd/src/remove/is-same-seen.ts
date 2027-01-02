import type { MayGo } from './seen-in.ts';

// Whether all that git ignores is as it was.
export const isSameSeen = (one: MayGo, other: MayGo): boolean =>
  one.mark === other.mark &&
  one.ignored.length === other.ignored.length &&
  one.ignored.every((name) => other.ignored.includes(name));
