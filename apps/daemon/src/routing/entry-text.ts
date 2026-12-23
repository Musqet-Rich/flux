// The text of one inbox entry's line in a wake (ADR 0042 § 8): flattened to one line, any `[flux`
// inside escaped so a child's text can never pass for a daemon line, and capped at 600
// characters. A `stopped` entry carries the last 500 characters of the reply first and the turn's
// notify summaries after (§ 19), so the cap never cuts off the question the reply ended on. A
// reported turn carries its summaries and then the last 200 characters of the text after its last
// notify (§ 19), with whatever decided the turn first; each further report that needs someone adds
// its own 600 characters, so a second need in one turn is never cut off by the first.

const cap = 600;
const stoppedTail = 500;
const reportTail = 200;
const separator = ' | ';

const flatten = (text: string): string => text.replaceAll(/\s+/gu, ' ').trim();

const escape = (text: string): string => text.replaceAll(/\[(flux)/giu, '\\[$1');

// A pair's first half reads as one code point above the basic plane; its second half alone reads
// as the bare low surrogate.
const startsPair = (text: string, at: number): boolean => (text.codePointAt(at) ?? 0) > 0xff_ff;

const endsPair = (text: string, at: number): boolean => {
  const code = text.codePointAt(at) ?? 0;
  return code >= 0xdc_00 && code <= 0xdf_ff;
};

// Cut at `max` characters, ending on `…`, without splitting a surrogate pair. It escapes nothing:
// give it only text already escaped, or text no agent reads.
const cut = (text: string, max: number): string => {
  if (text.length <= max) return text;
  let end = max - 1;
  if (startsPair(text, end - 1)) end -= 1;
  return `${text.slice(0, end)}…`;
};

// The last `max` characters, starting on `…` when cut.
const tail = (text: string, max: number): string => {
  if (text.length <= max) return text;
  let start = text.length - max + 1;
  if (endsPair(text, start)) start += 1;
  return `…${text.slice(start)}`;
};

const clip = (text: string): string => cut(escape(flatten(text)), cap);

const join = (parts: readonly string[]): string => parts.filter((p) => p !== '').join(separator);

const stopped = (reply: string, summaries: readonly string[]): string =>
  clip(join([tail(flatten(reply), stoppedTail), ...summaries.map((s) => flatten(s))]));

// `needs` (the deciding report first, each with the cap to itself) go before the `rest`, so the
// cap never cuts them; a turn with none, or one, has the one cap.
const report = (needs: readonly string[], rest: readonly string[], after: string): string => {
  const end = tail(flatten(after), reportTail);
  const others = [...rest, end].map((s) => escape(flatten(s)));
  const room = cap + (cap + separator.length) * Math.max(0, needs.length - 1);
  return cut(join([...needs.map((s) => clip(s)), ...others]), room);
};

// A line clipped to `max` characters, such as § 5's operator message (100).
const short = (text: string, max: number): string => cut(escape(flatten(text)), max);

// The same for a line only a person reads (a push, ADR 0049): no agent sees it, so nothing is
// escaped.
const plain = (text: string, max: number): string => cut(flatten(text), max);

// A router note's line: its own words first, then an entry line already made, within the cap; a
// line of several needs is already past it and is kept whole.
const prefixed = (prefix: string, line: string): string => {
  const whole = `${escape(flatten(prefix))}${separator}${line}`;
  return line.length > cap ? whole : cut(whole, cap);
};

export const entryText: {
  cap: number;
  cut: typeof cut;
  clip: typeof clip;
  short: typeof short;
  plain: typeof plain;
  prefixed: typeof prefixed;
  stopped: typeof stopped;
  report: typeof report;
} = { cap, cut, clip, short, plain, prefixed, stopped, report };
