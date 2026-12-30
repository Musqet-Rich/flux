import type { SessionState } from '@flux/protocol';

import { freshState } from './fresh-state.ts';
import { madeUpSent } from './made-up-sent.ts';
import { madeUpBuilders } from './made-up-builders.ts';
import type { Step } from './made-up-steps.ts';
import type { MadeUp } from './made-up-team.ts';
import { madeUpTeam } from './made-up-team.ts';
import { network } from './network.ts';
import type { Draft } from './pretend-log.ts';

const minute = 60_000;

const { idOf, director } = madeUpTeam;
const sessions = [...madeUpTeam.sessions, ...madeUpBuilders];

const turnOf = (name: string, at: number): string => `${name}-turn-${String(at + 1)}`;
const lastTurn = ({ name, talk }: MadeUp): string => turnOf(name, talk.length - 1);

const talk = ({ name, box, ...one }: MadeUp, end: number): Draft[] => {
  const base = { session: idOf({ name, box }), term: 1, box };
  const { usage = network.usage } = one;
  return one.talk.flatMap(([asked, answered], at): Draft[] => {
    const turn = turnOf(name, at);
    const id = `${name}-message-${String(at + 1)}`;
    const left = one.talk.length - at - 1;
    const time = end - left * minute;
    const how = left === 0 ? (one.how ?? 'finished') : 'finished';
    return [
      { ...base, time, kind: 'msg.user', body: { id, from: 'operator', turn, text: asked } },
      { ...base, time, kind: 'msg.agent', body: { turn, text: answered } },
      {
        ...base,
        time,
        kind: 'turn.ended',
        body: {
          turn,
          how,
          read: [id],
          account: network.account,
          tools: 3,
          files: 1,
          // Of one that was cut nobody knows it.
          ...(how !== 'cut' && { usage }),
        },
      },
    ];
  });
};

// The commands are in no session: they only name one.
const isCommand = ({ kind }: Step): boolean => kind === 'command' || kind === 'command.result';

const stepsBefore = (one: MadeUp, end: number): Draft[] => {
  const { before = [], box } = one;
  return before.flatMap((step, at): Draft[] => {
    const time = end - (before.length - at) * minute;
    return [{ ...step, box, time, ...(!isCommand(step) && { session: idOf(one), term: 1 }) }];
  });
};

const sentIn = (
  base: Pick<Draft, 'session' | 'term' | 'box' | 'time'>,
  turn: string,
  sent: (typeof madeUpSent)[number],
): Draft => ({ ...base, kind: 'msg.file', body: { ...sent, turn } });

// What the last turn left behind.
const left = (one: MadeUp, time: number): Draft[] => {
  const { name, choices, report, queued, hasSent = false } = one;
  const base = { session: idOf(one), box: one.box, term: 1, time };
  const turn = lastTurn(one);
  return [
    ...(hasSent ? madeUpSent.map((sent) => sentIn(base, turn, sent)) : []),
    ...(choices ? [{ ...base, kind: 'choices', body: { turn, options: choices } } as const] : []),
    ...(report
      ? [{ ...base, kind: 'report', body: { id: `${name}-report`, turn, ...report } } as const]
      : []),
    ...(queued
      ? [
          {
            ...base,
            kind: 'queue',
            body: {
              id: `${name}-queued`,
              from: 'operator',
              mode: 'queue',
              status: queued.status,
              turn: null,
              reports: null,
              message: { text: queued.text },
            },
          } as const,
        ]
      : []),
  ];
};

// What the operator has done with it in the inbox (4-session-life, 2.3).
const marks = (one: MadeUp, now: number, end: number): Draft[] => {
  const base = { session: idOf(one), time: end };
  const { place, isSeen = false, isDeleted = false } = one;
  const turn = lastTurn(one);
  const until = typeof place?.until === 'number' ? now + place.until : null;
  return [
    ...(isSeen
      ? [{ ...base, kind: 'session.mark', body: { name: 'seen', value: turn } } as const]
      : []),
    ...(place
      ? [
          {
            ...base,
            kind: 'session.mark',
            body: { name: 'place', value: { ...place, until, turn, at: end } },
          } as const,
        ]
      : []),
    ...(isDeleted ? [{ ...base, kind: 'session.deleted', body: { deleted: true } } as const] : []),
  ];
};

const write = (one: MadeUp, now: number): Draft[] => {
  const { box, title, how = 'finished', reportsTo = null } = one;
  const base = { session: idOf(one), box };
  const end = now - one.quiet;
  const start = end - one.talk.length * minute;
  const repo = one.repo === undefined ? null : { remote: one.repo };
  const state: SessionState = {
    ...freshState,
    since: end,
    turn: { id: lastTurn(one), openedBy: 'message', ended: end, how },
    context: 84_000,
    repo,
    ...one.state,
    awaySince: one.state.why === 'away' ? end : null,
    background: one.state.background?.map((work) => ({ ...work, since: end })) ?? null,
  };
  return [
    {
      ...base,
      time: start - (one.before ?? []).length * minute,
      kind: 'session.created',
      body: { agent: 'claude', repo, reportsTo, title, message: { text: one.talk[0]?.[0] ?? '' } },
    },
    ...stepsBefore(one, start),
    ...talk(one, end),
    ...left(one, end),
    { ...base, term: 1, time: end, kind: 'session.state', body: state },
    ...marks(one, now, end),
  ];
};

// The sessions there are at the start. All of it is invented.
export const madeUpSessions = (now: number): Draft[] => [
  ...sessions.flatMap((one) => write(one, now)),
  { kind: 'setting', body: { name: 'director', value: director } },
];
