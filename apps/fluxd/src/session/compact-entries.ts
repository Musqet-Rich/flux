import type { SessionState } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import type { ContextSize } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { afterTurn } from './after-turn.ts';
import { compactPoint } from './compact-point.ts';
import type { SessionLog } from './session-log.ts';
import { standingWords } from './standing-words.ts';
import { turnEntries } from './turn-entries.ts';

// What came of compacting a context between two turns.
export type Compacted =
  | { readonly how: 'compacted'; readonly before: number; readonly size: Sized }
  | { readonly how: 'failed'; readonly reason: string }
  | { readonly how: 'stopped' }
  // Its size did not ask for it after all, or there is nothing yet. `isAsked`: somebody waits for it.
  | { readonly how: 'nothing'; readonly isAsked: boolean; readonly size?: Sized | undefined }
  // The agent was let go of before it could begin, or had opened a turn by itself.
  | { readonly how: 'put-off'; readonly asked: Asked | null };

type Sized = Pick<ContextSize, 'size' | 'compactsAtMost'>;
type Asked = NonNullable<NonNullable<SessionState['afterTurn']>['compact']>;

export interface CompactingOver {
  readonly drafts: readonly Draft[];
  // No turn has room any more, so the session needs its person.
  readonly isFull: boolean;
}

const { note } = turnEntries;

const always =
  'Keep every open order, question and promise, and the ids of reports that were dealt with.';

// It is under way, and no longer waits. All else of the state stays.
const begin = (log: SessionLog): Draft[] => [
  log.change({ doing: 'compact', afterTurn: afterTurn(log.state(), { compact: null }) }),
];

// By this command, if it was stopped.
const result = (id: string | undefined): Draft[] =>
  id === undefined ? [] : [{ kind: 'command.result', body: { id, state: 'done', code: null } }];

// For the summary. `keep`: what the person said.
const words = (keep: string | undefined): string =>
  keep === undefined || keep.trim() === '' ? always : `${always} Keep this as well: ${keep.trim()}`;

const count = (tokens: number): string => tokens.toLocaleString('en-US');
const fromTo = (before: number, after: number): string =>
  `from ${count(before)} to ${count(after)} tokens`;

// What the session holds, and where it compacts if that is not at the setting.
const sizes = (
  log: SessionLog,
  setting: number | undefined,
  { size: context, compactsAtMost }: Sized,
): Partial<SessionState> => {
  if (setting === undefined) return { context };
  const at = compactPoint.at(log.state(), setting, compactsAtMost);
  return { context, compactAt: compactPoint.stored(at, setting) };
};

// The same after a turn. Nothing if all of it is in the log.
const noted = (log: SessionLog, setting: number | undefined, size: Sized): Draft[] => {
  const change = sizes(log, setting, size);
  const state: Record<string, unknown> = { ...log.state() };
  const isKnown = Object.entries(change).every(([name, value]) =>
    isDeepStrictEqual(state[name] ?? null, value),
  );
  return isKnown ? [] : [log.change(change)];
};

const compacted = (
  log: SessionLog,
  setting: number | undefined,
  { size: left, compactsAtMost }: Sized,
): { change: Partial<SessionState>; isFull: boolean } => {
  const change = { context: left, contextCompacted: left };
  if (setting === undefined) return { change, isFull: false };
  const { at, isFull } = compactPoint.after(log.state(), setting, left, compactsAtMost);
  return { change: { ...change, compactAt: compactPoint.stored(at, setting) }, isFull };
};

// The agent did it by itself, inside a turn.
const inside = (
  log: SessionLog,
  setting: number | undefined,
  { before, size }: { before: number; size: Sized },
): Draft[] => [
  note(log, `The agent compacted its context during its work, ${fromTo(before, size.size)}.`),
  log.change(compacted(log, setting, size).change),
];

const full =
  'The context of this session is full: compacting leaves too little room for its model. Pick a model with a larger window, or write to try again.';

const succeeded = (
  log: SessionLog,
  setting: number | undefined,
  { before, size }: Extract<Compacted, { how: 'compacted' }>,
): CompactingOver => {
  const { change, isFull } = compacted(log, setting, size);
  const { why, doing } = log.state() ?? {};
  // The agent may have opened a turn meanwhile, and that one is not cut off.
  const isNow = isFull && doing === 'compact';
  return {
    isFull: isNow,
    drafts: [
      note(log, `The context was compacted, ${fromTo(before, size.size)}.`),
      ...(isNow ? [note(log, full)] : []),
      log.change({
        ...change,
        ...(isNow && { run: 'needs_you', why: 'context_full' }),
        ...(!isFull && why === 'context_full' && { run: 'finished', why: null }),
      }),
    ],
  };
};

const cameOf = (
  log: SessionLog,
  setting: number | undefined,
  outcome: Exclude<Compacted, { how: 'compacted' }>,
): Draft[] => {
  if (outcome.how === 'failed') {
    return [note(log, `The context could not be compacted: ${outcome.reason}`)];
  }
  if (outcome.how === 'stopped') {
    return [note(log, 'Compacting the context was stopped. The history stays as it was.')];
  }
  if (outcome.how === 'put-off') {
    const { asked } = outcome;
    return asked ? [log.change({ afterTurn: afterTurn(log.state(), { compact: asked }) })] : [];
  }
  return [
    ...(outcome.isAsked ? [note(log, 'There is nothing to compact yet.')] : []),
    ...(outcome.size === undefined ? [] : noted(log, setting, outcome.size)),
  ];
};

// A turn that the agent opened by itself meanwhile goes on.
const isOver = (log: SessionLog): Draft[] =>
  log.state()?.doing === 'compact' ? [log.change({ doing: 'none' })] : [];

const over = (log: SessionLog, setting: number | undefined, outcome: Compacted): CompactingOver => {
  const { drafts, isFull } =
    outcome.how === 'compacted'
      ? succeeded(log, setting, outcome)
      : { drafts: cameOf(log, setting, outcome), isFull: false };
  return { drafts: [...drafts, ...isOver(log)], isFull };
};

const wasEnded =
  'fluxd was ended while it compacted the context. The history is as it was before that, or as it is after it.';

// A fluxd that is gone began it. If its size still asks for it, it is done again before the next turn.
const cutShort = (log: SessionLog): Draft[] => [
  note(log, wasEnded),
  log.change({ doing: 'none', ...standingWords.doubted(log) }),
];

// What is written while the context of a session is compacted (4-session-life, 3.9).
export const compactEntries = {
  begin,
  words,
  noted,
  inside,
  stopping: turnEntries.holdBack,
  over,
  result,
  cutShort,
};
