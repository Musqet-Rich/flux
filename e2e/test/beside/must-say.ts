import type { Seen } from './look-at.ts';

// In place of what launchd does not say of a service, and of a service file that is not there.
export const unsaid = 'launchd does not say';
export const noFile = 'there is no file';

// To be asked of whatever is compared with later. macOS promises nothing about how launchd puts it: what
// is not found there would be the same before and after, whatever has happened.
export const mustSay = (before: Seen): Seen => {
  const missing = [...before].filter(([, said]) => said.includes(unsaid) || said.includes(noFile));
  if (missing.length === 0) return before;
  throw new TypeError(`nothing to compare with: ${missing.map(([name]) => name).join(', ')}`);
};
