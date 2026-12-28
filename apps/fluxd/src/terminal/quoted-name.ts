import { shownName } from '../members/shown-name.ts';

// A name that a member gave itself, for the middle of a line. Without a quote of its own, or it
// could end there and go on as if fluxd said the rest. Nothing if it has none that can be shown.
export const quotedName = (name: string | undefined): string | undefined => {
  const shown = shownName(name);
  return shown === undefined ? undefined : `"${shown.replaceAll('"', "'")}"`;
};
