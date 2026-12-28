import type { SessionState } from '@flux/protocol';

import { freshState } from './fresh-state.ts';
import { network } from './network.ts';
import type { Draft } from './pretend-log.ts';

const minute = 60_000;

interface MadeUp {
  name: string;
  box: string;
  title: string;
  reportsTo?: string;
  repo?: string;
  // Minutes since the last thing in it.
  quiet: number;
  // What was said and answered, a turn each.
  talk: readonly (readonly [string, string])[];
  state: Pick<SessionState, 'run'> & Partial<SessionState>;
  choices?: string[];
}

const idOf = ({ box, name }: Pick<MadeUp, 'box' | 'name'>): string => `${box}-${name}`;
const director = { box: network.harbour, name: 'director' };

// Long enough for several pages.
const longTalk = Array.from({ length: 90 }, (_, at): readonly [string, string] => [
  `Check page ${String(at + 1)} of the guide.`,
  `Page ${String(at + 1)} is right. Two links pointed to an old address, and I changed them.`,
]);

const sessions: readonly MadeUp[] = [
  {
    ...director,
    title: 'Director',
    quiet: 4,
    talk: [
      ['Morning. What is the team on?', 'The export fix is ready. The guide needs new pictures.'],
      ['And tonight?', 'Shall I ship the export fix tonight, or wait and send both together?'],
    ],
    state: { run: 'needs_you', why: 'question' },
    choices: ['Ship it tonight', 'Wait for both'],
  },
  {
    name: 'export',
    box: network.workshop,
    title: 'Export rounding',
    reportsTo: idOf(director),
    repo: 'example.invalid/team/lantern',
    quiet: 18,
    talk: [['Totals are a cent off.', 'They now round once, at the end. All **212 tests** pass.']],
    state: { run: 'finished', branch: 'export-rounding' },
  },
  {
    name: 'guide',
    box: network.harbour,
    title: 'Check the guide',
    repo: 'example.invalid/team/fieldnotes',
    quiet: 55,
    talk: longTalk,
    state: { run: 'finished' },
  },
  {
    name: 'asleep',
    box: network.attic,
    title: 'Sort the old photos',
    quiet: 9 * 60,
    talk: [['Sort them by year.', 'Done: 14 folders, one per year.']],
    state: { run: 'finished' },
  },
];

const turnOf = (name: string, at: number): string => `${name}-turn-${String(at + 1)}`;

const talk = ({ name, box, ...one }: MadeUp, end: number): Draft[] => {
  const base = { session: idOf({ name, box }), term: 1, box };
  return one.talk.flatMap(([asked, answered], at): Draft[] => {
    const turn = turnOf(name, at);
    const id = `${name}-message-${String(at + 1)}`;
    const time = end - (one.talk.length - at - 1) * minute;
    return [
      { ...base, time, kind: 'msg.user', body: { id, from: 'operator', turn, text: asked } },
      { ...base, time, kind: 'msg.agent', body: { turn, text: answered } },
      {
        ...base,
        time,
        kind: 'turn.ended',
        body: { turn, how: 'finished', read: [id], account: network.account, tools: 3, files: 1 },
      },
    ];
  });
};

const write = (one: MadeUp, now: number): Draft[] => {
  const { name, box, title, choices } = one;
  const base = { session: idOf(one), box };
  const end = now - one.quiet * minute;
  const start = end - one.talk.length * minute;
  const repo = one.repo === undefined ? null : { remote: one.repo };
  const turn = turnOf(name, one.talk.length - 1);
  const state: SessionState = {
    ...freshState,
    since: end,
    turn: { id: turn, openedBy: 'message', ended: end, how: 'finished' },
    context: 84_000,
    repo,
    ...one.state,
  };
  return [
    {
      ...base,
      time: start,
      kind: 'session.created',
      body: {
        agent: 'claude',
        repo,
        reportsTo: one.reportsTo ?? null,
        title,
        message: { text: one.talk[0]?.[0] ?? title },
      },
    },
    ...talk(one, end),
    ...(choices === undefined
      ? []
      : [
          {
            ...base,
            term: 1,
            time: end,
            kind: 'choices',
            body: { turn, options: choices },
          } as const,
        ]),
    { ...base, term: 1, time: end, kind: 'session.state', body: state },
  ];
};

// The sessions there are at the start. All of it is invented.
export const madeUpSessions = (now: number): Draft[] => [
  ...sessions.flatMap((one) => write(one, now)),
  { kind: 'setting', body: { name: 'director', value: idOf(director) } },
];
