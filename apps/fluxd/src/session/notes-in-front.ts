import { firstOf } from '../notes/first-of.ts';
import { managers } from '../notes/managers.ts';
import { notesOf } from '../notes/notes-of.ts';
import { quoteRule } from '../team/quote-rule.ts';
import { setApart } from '../team/set-apart.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';

// In characters, as the agent gets them.
const most = 20_000;

const team =
  'Before anything else call `flux_read`: it shows your team, what each one reported last, and what is still open.';

const quoted = (text: string, path: string): string => {
  const whole = setApart(text);
  const isCut = whole.length > most;
  return [
    `These are your notes from before, as Flux last read them in \`${path}\`. ${quoteRule}`,
    isCut ? firstOf(whole, most) : whole,
    ...(isCut ? [`That is only the beginning of your notes. Read the rest in \`${path}\`.`] : []),
  ].join('\n\n');
};

// What a manager gets below its card if it begins anew: its context was cleared, or its history is gone
// (4-session-life, 3.10). In a frame of their own, so that nothing in them can be taken for the words of
// Flux or the operator. Nothing if it has done nothing yet.
export const notesInFront = (
  { log, notes }: Pick<SessionParts, 'log' | 'notes'>,
  { session, state }: Pick<SessionLog, 'session' | 'state'>,
  role: string | undefined,
): readonly string[] => {
  if (!managers.has(role)) return [];
  const text = notesOf(log, session);
  if (text !== undefined) return [quoted(text, notes.path(session)), team];
  return (state()?.history ?? null) === null ? [] : [team];
};
