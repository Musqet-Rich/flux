import type { Running } from '../running-agent.ts';
import { A } from './message-ids.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { opened, spent } = scenarioParts;
const name = 'mcp__flux__flux_try';
const reported = [`tool-started ${name}`, 'tool-ended: noted'];

// A turn that fluxd has go on as it is about to end, the first time. Gives back how often it was asked.
const asking = (
  one: Pick<Scenario, 'name' | 'answerTo' | 'expected' | 'settings'>,
  run = async ({ next }: Running): Promise<unknown> => next('turn-ended'),
): Scenario => {
  let count = 0;
  return {
    ...one,
    tools: {
      list: [{ name: 'flux_try', about: 'Made up.', input: { type: 'object' } }],
      call: () => Promise.resolve({ text: 'noted', failed: false }),
    },
    atEnd: () => {
      count += 1;
      return count === 1 ? 'MARK-report' : undefined;
    },
    run: async (running) => {
      count = 0;
      running.session.send({ id: A, text: 'MARK-one' });
      await run(running);
      return count;
    },
    read: [A],
  };
};

// Has the words of fluxd in it, and does as they say.
const obeys: Scenario['answerTo'] = ({ marks, result }) => {
  if (result) return { say: 'reported' };
  if (!marks.includes('report')) return { say: 'the end' };
  return marks.includes('own') ? { say: 'both' } : { tool: name, input: {} };
};
const said = [...opened, 'text: the end', ...reported, 'text: reported'];

const obeyed = asking({
  name: 'report-asked',
  answerTo: obeys,
  expected: [...said, `finished [a] ${spent(3)} files=0`, 'gave 2'],
});

const ignored = asking({
  name: 'report-ignored',
  answerTo: ({ marks }) => ({ say: marks.includes('report') ? 'no' : 'the end' }),
  expected: [...opened, 'text: the end', 'text: no', `finished [a] ${spent(2)} files=0`, 'gave 2'],
});

const stopped = asking(
  {
    name: 'report-stopped',
    answerTo: ({ marks }) =>
      marks.includes('report') ? { begin: 'a long answer' } : { say: 'the end' },
    expected: [
      ...opened,
      'text: the end',
      'text: a long answer',
      `stopped [a] ${spent(2)} files=0`,
      'gave 1',
    ],
  },
  async ({ session, next }) => {
    await next('text-part');
    await next('text');
    await next('text-part');
    await session.stop();
  },
);

const ownHook = {
  Stop: [
    {
      hooks: [
        {
          type: 'command',
          command: `grep -q '"stop_hook_active":true' || echo '{"decision":"block","reason":"MARK-own"}'`,
        },
      ],
    },
  ],
};

// The words of both are in one request.
const beside = asking({
  name: 'report-beside',
  settings: { hooks: ownHook },
  answerTo: obeys,
  expected: [
    ...opened,
    'text: the end',
    'text: both',
    `finished [a] ${spent(2)} files=0`,
    'gave 2',
  ],
});

// That turns off the hooks of the person, and not the question of fluxd.
const hooksOff = asking({
  name: 'report-hooks-off',
  settings: { hooks: ownHook, disableAllHooks: true },
  answerTo: obeys,
  expected: [...said, `finished [a] ${spent(3)} files=0`, 'gave 2'],
});

// Claude Code answers some orders by itself. No model is asked.
const ownOrder: Scenario = {
  name: 'own-order',
  answerTo: () => ({ say: 'the end' }),
  atEnd: () => 'MARK-report',
  run: async ({ session, next }) => {
    session.send({ id: A, text: '/cost' });
    await next('turn-ended');
  },
  read: [A],
  expected: [
    ...opened,
    [
      'text: Estimated cost:        $0.0000',
      'Total duration (API):  0s',
      'Total duration (wall): 0s',
      'Total code changes:    0 lines added, 0 lines removed',
      'Usage:                 0 input, 0 output, 0 cache read, 0 cache write',
    ].join('\n'),
    'finished [a] files=0 by itself',
  ],
};

export const reportScenarios: readonly Scenario[] = [
  obeyed,
  ignored,
  stopped,
  beside,
  hooksOff,
  ownOrder,
];
