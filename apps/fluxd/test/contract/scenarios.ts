// What Flux relies on Claude Code for, one case each. `expected` is what the session runner is to
// see. The same list runs with the recordings, in every test run, and with a real program, by
// hand: see claude.ts.
import { backgroundScenarios } from './background-scenarios.ts';
import { hookScenarios } from './hook-scenarios.ts';
import { failingScenarios } from './failing-scenarios.ts';
import { A, B, C } from './message-ids.ts';
import { modelScenarios } from './model-scenarios.ts';
import { pictureScenarios } from './picture-scenarios.ts';
import { reportScenarios } from './report-scenarios.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';
import { toolScenarios } from './tool-scenarios.ts';

const { shell, opened, spent, oneTurn } = scenarioParts;

export const scenarios: readonly Scenario[] = [
  {
    name: 'turns',
    answerTo: ({ marks }) => ({ say: `answer to ${marks.join(' ')}` }),
    run: async (running) => {
      const { session, next } = running;
      const { window } = await session.contextSize();
      await oneTurn(running);
      await session.setModel('haiku');
      await session.setEffort('low');
      session.send({ id: B, text: 'MARK-two' });
      await next('turn-ended');
      const size = await session.contextSize();
      return [window, size.window, size.compactsAt, await session.takeUsage()];
    },
    expected: [
      ...opened,
      'text: answer to one',
      `finished [a] ${spent(1)} files=0`,
      'b waiting',
      'turn-opened message',
      'b read',
      'model haiku',
      'text: answer to two',
      `finished [b] ${spent(1, 7)} files=0`,
      'gave [233000,1000000,200000,[]]',
    ],
    read: [A, B],
  },
  {
    name: 'steer',
    answerTo: ({ marks, result }) =>
      result ? { say: marks.includes('two') ? 'both' : 'only one' } : shell('sleep 1; echo made'),
    run: async ({ session, next }) => {
      session.send({ id: A, text: 'MARK-one' });
      await next('tool-started');
      session.send({ id: B, text: 'MARK-two' });
      await next('turn-ended');
    },
    expected: [
      ...opened,
      'tool-started Bash',
      'b waiting',
      'tool-ended: made',
      'b read',
      'text: both',
      `finished [a b] ${spent(2)} files=0`,
    ],
    read: [A, B],
  },
  {
    // Messages that waited for the end of a turn are read together, in one turn.
    name: 'together',
    answerTo: ({ marks }) =>
      marks.includes('first') ? { say: 'first', afterMs: 500 } : { say: 'both' },
    run: async ({ session, next }) => {
      session.send({ id: C, text: 'MARK-first' });
      await next('turn-opened');
      session.send({ id: A, text: 'MARK-one' });
      session.send({ id: B, text: 'MARK-two' });
      await next('turn-ended');
      await next('turn-ended');
    },
    expected: [
      'c waiting',
      'turn-opened message',
      'c read',
      'model sonnet',
      'a waiting',
      'b waiting',
      'text: first',
      `finished [c] ${spent(1)} files=0`,
      'turn-opened message',
      'a read',
      'b read',
      'text: both',
      `finished [a b] ${spent(1)} files=0`,
    ],
    read: [A, B, C],
  },
  {
    name: 'cut',
    answerTo: () => shell('echo made; sleep 30'),
    run: async ({ session, next }) => {
      session.send({ id: A, text: 'MARK-one' });
      await next('tool-started');
      return (await session.takeUsage()).map((one) => [
        [one.input, one.cacheRead, one.cacheWrite5m, one.cacheWrite1h, one.output].join(' '),
        one.cost?.toFixed(6),
      ]);
    },
    expected: [...opened, 'tool-started Bash', 'gave [["10 30 8 12 5","0.000141"]]'],
    read: [A],
  },
  {
    name: 'stop',
    answerTo: () => ({ begin: 'a long answer' }),
    run: async ({ session, next }) => {
      session.send({ id: A, text: 'MARK-one' });
      await next('text-part');
      session.send({ id: B, text: 'MARK-two' });
      await session.stop();
    },
    expected: [
      ...opened,
      'b waiting',
      'b dropped',
      'text: a long answer',
      `stopped [a] ${spent(1)} files=0`,
    ],
    read: [A],
  },
  {
    name: 'permission',
    permission: 'ask',
    answerTo: ({ marks, result }) => (result ? { say: 'done' } : shell(`touch ${marks.join(' ')}`)),
    run: async ({ session, next }) => {
      session.send({ id: A, text: 'MARK-one' });
      session.answer((await next('permission-asked')).id, { allow: true });
      await next('turn-ended');
      session.send({ id: B, text: 'MARK-two' });
      const { id } = await next('permission-asked');
      session.answer(id, { allow: false, reason: 'not now' });
      await next('turn-ended');
    },
    expected: [
      ...opened,
      'tool-started Bash',
      'permission-asked Bash',
      'tool-ended: (Bash completed with no output)',
      'text: done',
      `finished [a] ${spent(2)} files=0`,
      'b waiting',
      'turn-opened message',
      'b read',
      'tool-started Bash',
      'permission-asked Bash',
      'tool-ended failed: not now',
      'text: done',
      `finished [b] ${spent(2)} files=0`,
    ],
    read: [A, B],
  },
  {
    // A message that was dropped is given again to the next process, and is read there once.
    name: 'dropped',
    answerTo: ({ marks, result }) =>
      result || marks.includes('two')
        ? { say: ['done', ...marks].join(' ') }
        : shell('sleep 1; echo made'),
    run: async ({ session, next }) => {
      session.send({ id: A, text: 'MARK-one' });
      await next('tool-started');
      session.send({ id: B, text: 'MARK-two' });
      const cancelled = [await session.cancel(B), await session.cancel(A)];
      await next('turn-ended');
      return [...cancelled, session.send({ id: B, text: 'MARK-two' })];
    },
    resumed: async ({ session, next }) => {
      session.send({ id: B, text: 'MARK-two' });
      await next('turn-ended');
      return [A, B].map((id) => session.send({ id, text: '' }));
    },
    expected: [
      ...opened,
      'tool-started Bash',
      'b waiting',
      'b dropped',
      'tool-ended: made',
      'text: done',
      `finished [a] ${spent(2)} files=0`,
      'gave [true,false,"resume-first"]',
      'b waiting',
      'turn-opened message',
      'b read',
      'model sonnet',
      'text: done two',
      `finished [b] ${spent(1)} files=0`,
      'gave ["repeat","repeat"]',
    ],
    read: [A, B],
  },
  {
    // Of a model without a price in it, it says that the cost is a guess.
    name: 'unpriced',
    answerTo: () => ({ say: 'fine' }),
    model: 'made-up-model',
    run: oneTurn,
    expected: [
      'a waiting',
      'turn-opened message',
      'a read',
      'model made-up-model',
      'text: fine',
      `finished [a] ${spent(1, 282)} guessed files=0`,
    ],
    read: [A],
  },
  {
    name: 'files',
    answerTo: ({ result }) =>
      result
        ? { say: 'done' }
        : { tool: 'Write', input: { file_path: 'made.txt', content: 'made' } },
    run: oneTurn,
    expected: [
      ...opened,
      'tool-started Write',
      'tool-ended: File created successfully at: made.txt',
      'text: done',
      `finished [a] ${spent(2)} files=1`,
    ],
    read: [A],
  },
  {
    name: 'compact',
    answerTo: () => ({ say: 'fine' }),
    run: async (running) => {
      await oneTurn(running);
      const { ok } = await running.session.compact('the plan');
      return ok;
    },
    expected: [
      ...opened,
      'text: fine',
      `finished [a] ${spent(1)} files=0`,
      'compacted',
      'gave true',
    ],
    read: [A],
  },
  ...modelScenarios,
  ...pictureScenarios,
  ...backgroundScenarios,
  ...failingScenarios,
  ...toolScenarios,
  ...hookScenarios,
  ...reportScenarios,
  {
    // A hook of the person's runs at the start, and it thinks before it answers. Flux shows neither.
    name: 'known-kinds',
    settings: { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo made' }] }] } },
    answerTo: () => ({ say: 'answer', thinks: 'made up '.repeat(200) }),
    run: oneTurn,
    expected: [...opened, 'text: answer', `finished [a] ${spent(1)} files=0`],
    read: [A],
  },
];
