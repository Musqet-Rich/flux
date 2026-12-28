import { shownName } from '../members/shown-name.ts';

// All that looks like the quote at its end, also two single ones side by side.
const quotes =
  /["'\u02BA\u02DD\u02EE\u05F4\u201C-\u201F\u2033\u2036\u275D\u275E\u3003\u301D-\u301F\uFF02]+/gu;

// A name that a member gave itself, for the middle of a line. Without a quote of its own, or it
// could end there and go on as if fluxd said the rest. Nothing if it has none that can be shown.
export const quotedName = (name: string | undefined): string | undefined => {
  const shown = shownName(name);
  return shown === undefined ? undefined : `"${shown.replaceAll(quotes, "'")}"`;
};
