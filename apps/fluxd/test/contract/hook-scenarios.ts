import { A, B, C } from './message-ids.ts';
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

// Not the words of the real one, or each new sentence in that would need a new recording.
const card = 'This is from Flux. It is your role in this session: MARK-card.';

// The same with the card of a role, which was in front of the first message as well. The next request
// has it once: the one from before is gone with all else that was summed up.
const cardInside: Scenario = {
  ...compactInside,
  name: 'card-inside',
  afterCompact: () => `${card}\n\nMARK-again`,
  answerTo: ({ marks, result, summary }) => {
    if (summary) return { say: 'a summary' };
    const cards = marks.filter((mark) => mark === 'card').length;
    if (marks.includes('again')) return { say: `it has ${String(cards)} card` };
    if (marks.includes('two')) return { tool: 'Bash', input, size: 230_000 };
    return result ? { say: 'it was not told' } : shell('echo MARK-two');
  },
  run: async ({ session, next }) => {
    session.send({ id: A, text: `[From the operator]\n\n${card}\n\nMARK-one` });
    await next('turn-ended');
  },
  expected: compactInside.expected.map((line) =>
    line === 'text: it was told' ? 'text: it has 1 card' : line,
  ),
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

// Says the names that are set and empty, never a value, and whether one that is held at a value is there.
const lookAround = shell(
  `echo "empty:" $(env | sed -n 's/=$//p' | sort) "address:" $([ -n "$ANTHROPIC_BASE_URL" ] && echo kept)`,
);
const looked = ['tool-started Bash', 'tool-ended: empty: address: kept', 'text: done'];

// What fluxd holds empty is not set for the commands of the agent: not at first, not after it compacted,
// and not in a session that goes on in another process.
const commandEnvironment: Scenario = {
  name: 'command-environment',
  answerTo: ({ result, summary }) => (result || summary ? { say: 'done' } : lookAround),
  run: async (running) => {
    await oneTurn(running);
    const { ok } = await running.session.compact('the plan');
    running.session.send({ id: B, text: 'MARK-two' });
    await running.next('turn-ended');
    return ok;
  },
  resumed: async ({ session, next }) => {
    session.send({ id: C, text: 'MARK-three' });
    await next('turn-ended');
  },
  expected: [
    ...opened,
    ...looked,
    `finished [a] ${spent(2)} files=0`,
    'compacted',
    'b waiting',
    'turn-opened message',
    'b read',
    ...looked,
    // With what it used to compact.
    `finished [b] ${spent(4)} files=0`,
    'gave true',
    'c waiting',
    'turn-opened message',
    'c read',
    'model sonnet',
    ...looked,
    `finished [c] ${spent(2)} files=0`,
  ],
  read: [A, B, C],
};

export const hookScenarios: readonly Scenario[] = [
  compactInside,
  cardInside,
  stoppedAfterHook,
  commandEnvironment,
];
