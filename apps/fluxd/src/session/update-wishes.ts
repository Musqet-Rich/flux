import { titleGiven } from './title-given.ts';

export interface UpdateWishes {
  readonly session: string;
  readonly title: string | undefined;
  readonly isStop: boolean;
  // Whether it is to be closed, or brought back. Nothing: neither.
  readonly closed: boolean | undefined;
}

const noSession = 'Say in "session" which one: the id of a session of your team.';
const badTitle = '"title" could not be read. Give it as text, or leave it out.';
const nothing = 'Say what to do with it: "title", "stop", "close" or "open".';
const both = 'It cannot be closed and opened in one go. Say which of the two.';
const named = new Set(['stop', 'close', 'open']);

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

// What a manager wants of a session of its team. A text says what is wrong. `false` asks for nothing, as an
// agent may fill in every field.
export const updateWishes = (input: Readonly<Record<string, unknown>>): UpdateWishes | string => {
  const { session, title, ...rest } = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== null && value !== undefined),
  );
  const isKnown = Object.keys(rest).every((name) => named.has(name));
  if (!isKnown)
    return 'It has no such field. It can only do what "title", "stop", "close" and "open" say.';
  if (!isText(session)) return noSession;
  if (title !== undefined && !isText(title)) return badTitle;
  const { stop = false, close = false, open = false } = rest;
  if ([stop, close, open].some((one) => typeof one !== 'boolean')) {
    return '"stop", "close" and "open" are true, or left out.';
  }
  if (close === true && open === true) return both;
  if (title === undefined && ![stop, close, open].includes(true)) return nothing;
  return {
    session: session.trim(),
    title: title === undefined ? undefined : titleGiven(title),
    isStop: stop === true,
    closed: close === true || open === true ? close === true : undefined,
  };
};
