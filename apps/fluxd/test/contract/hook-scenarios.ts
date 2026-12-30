import { A } from './message-ids.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { shell, opened, spent, oneTurn } = scenarioParts;
const input = { command: 'echo made', description: 'made up' };

// It compacts by itself in the middle of a turn, and asks fluxd what the agent is to know from there on.
// The next request to the model has that in it, and the turn goes on.
const compactInside: Scenario = {
  name: 'compact-inside',
  afterCompact: () => 'MARK-kept',
  // Not after its first step, when there is too little to sum up.
  answerTo: ({ marks, result, summary }) => {
    if (summary) return { say: 'a summary' };
    if (marks.includes('kept')) return { say: 'it was told' };
    if (marks.includes('two')) return { tool: 'Bash', input, size: 230_000 };
    return result ? { say: 'it was not told' } : shell('echo MARK-two');
  },
  run: oneTurn,
  expected: [
    ...opened,
    'tool-started Bash',
    'tool-ended: MARK-two',
    'tool-started Bash',
    'tool-ended: made',
    'compacted',
    'text: it was told',
    'finished [a] in=230040 read=150 write=40+60 out=25 cost=0.460685 files=0',
  ],
  read: [A],
};

// A hook of the person's own has it go on at the end of its turn, once. Stopped after that, the turn
// is a success by what it says itself.
const stoppedAfterHook: Scenario = {
  name: 'stopped-after-hook',
  settings: {
    hooks: {
      Stop: [
        {
          hooks: [
            {
              type: 'command',
              command: `grep -q '"stop_hook_active":true' || echo '{"decision":"block","reason":"MARK-again"}'`,
            },
          ],
        },
      ],
    },
  },
  answerTo: ({ marks }) =>
    marks.includes('again') ? { begin: 'a long answer' } : { say: 'the end' },
  run: async ({ session, next }) => {
    session.send({ id: A, text: 'MARK-one' });
    await next('text-part');
    await next('text');
    await next('text-part');
    await session.stop();
  },
  expected: [...opened, 'text: the end', 'text: a long answer', `stopped [a] ${spent(2)} files=0`],
  read: [A],
};

export const hookScenarios: readonly Scenario[] = [compactInside, stoppedAfterHook];
