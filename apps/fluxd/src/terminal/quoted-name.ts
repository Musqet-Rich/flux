import { shownName } from '../members/shown-name.ts';

// All that looks like the quote at its end.
const double =
  '"\\u02BA\\u02DD\\u02EE\\u02F6\\u05F4\\u201C-\\u201F\\u2033\\u2034\\u2036\\u2037\\u2057\\u275D\\u275E\\u2E42\\u3003\\u301D-\\u301F\\uFF02\\u{1F676}-\\u{1F678}';
// Two of these side by side look like it too. One alone is part of many names.
const single =
  "'`\\u00B4\\u02B9\\u02BB-\\u02BD\\u02C8\\u02CA\\u02CB\\u055A\\u05F3\\u2018-\\u201B\\u2032\\u2035\\u275B\\u275C\\uFF07\\uFF40";
const quotes = new RegExp(`[${double}${single}]{2,}|[${double}]`, 'gu');

// A name that a member gave itself, for the middle of a line. Without a quote of its own, or it
// could end there and go on as if fluxd said the rest. Nothing if it has none that can be shown.
export const quotedName = (name: string | undefined): string | undefined => {
  const shown = shownName(name);
  return shown === undefined ? undefined : `"${shown.replaceAll(quotes, "'")}"`;
};
