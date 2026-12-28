import { A } from './message-ids.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { shell, opened, spent, oneTurn } = scenarioParts;

// Work beside the turn: in the background, and by a subagent.
export const backgroundScenarios: readonly Scenario[] = [
  {
    name: 'background',
    answerTo: ({ notice, result }) => {
      if (notice) return { say: 'it is done' };
      return result ? { say: 'started' } : shell('sleep 1', { run_in_background: true });
    },
    run: async (running) => {
      await oneTurn(running);
      await running.next('turn-ended');
    },
    expected: [
      ...opened,
      'tool-started Bash',
      'background [made up]',
      'tool-ended: Command running in background',
      'text: started',
      `finished [a] ${spent(2)} files=0`,
      'background []',
      'turn-opened agent',
      'text: it is done',
      `finished [] ${spent(1)} files=0`,
    ],
    read: [A],
  },
  {
    // Its id is what stops it.
    name: 'stop-background',
    answerTo: ({ result }) =>
      result ? { say: 'started' } : shell('sleep 30', { run_in_background: true }),
    run: async (running) => {
      await oneTurn(running);
      const { work } = await running.next('background');
      await running.session.stopBackground(work[0]?.id ?? '');
      await running.next('background');
    },
    expected: [
      ...opened,
      'tool-started Bash',
      'background [made up]',
      'tool-ended: Command running in background',
      'text: started',
      `finished [a] ${spent(2)} files=0`,
      'background []',
    ],
    read: [A],
  },
  {
    name: 'subagent',
    answerTo: ({ marks, result }) => {
      if (marks.includes('inner')) return shell('echo MARK-below');
      if (marks.includes('below')) return { say: 'from below' };
      const input = {
        description: 'made up',
        prompt: 'MARK-inner',
        subagent_type: 'general-purpose',
        run_in_background: false,
      };
      return result ? { say: 'done' } : { tool: 'Agent', input };
    },
    run: oneTurn,
    expected: [
      ...opened,
      'tool-started Agent',
      'within tool-started Bash',
      'within tool-ended: MARK-below',
      'tool-ended:   <tools-used-before-summary>Bash</tools-used-before-summary>',
      'text: done',
      `finished [a] ${spent(4)} files=0`,
    ],
    read: [A],
  },
];
