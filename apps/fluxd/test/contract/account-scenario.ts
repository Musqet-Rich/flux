import { A, B, C } from './message-ids.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { opened, oneTurn, spent } = scenarioParts;

// Only the real program reads it, when this is run by hand: a test has what it said then.
// oxlint-disable-next-line no-restricted-properties
const inHours = (hours: number): string => String(Math.floor(Date.now() / 1000) + hours * 3600);
// What the server says of a subscription beside an answer, each part from 0 to 1. Claude Code passes on
// nothing of a time that is years away.
const used = (fiveHour: string, weekly: string): Record<string, string> => ({
  'anthropic-ratelimit-unified-status': 'allowed',
  'anthropic-ratelimit-unified-representative-claim': 'five_hour',
  'anthropic-ratelimit-unified-reset': inHours(2),
  'anthropic-ratelimit-unified-5h-status': 'allowed',
  'anthropic-ratelimit-unified-5h-utilization': fiveHour,
  'anthropic-ratelimit-unified-5h-reset': inHours(2),
  'anthropic-ratelimit-unified-7d-status': 'allowed',
  'anthropic-ratelimit-unified-7d-utilization': weekly,
  'anthropic-ratelimit-unified-7d-reset': inHours(90),
});

// Said with the first answer and then only when it has changed.
export const accountScenario: Scenario = {
  name: 'account-used',
  signsInBy: 'CLAUDE_CODE_OAUTH_TOKEN',
  answerTo: ({ marks }) => ({
    say: 'fine',
    headers: marks.includes('three') ? used('0.31', '0.5') : used('0.29', '0.5'),
  }),
  run: async (running) => {
    const { session, next } = running;
    await oneTurn(running);
    session.send({ id: B, text: 'MARK-two' });
    await next('turn-ended');
    session.send({ id: C, text: 'MARK-three' });
    await next('turn-ended');
  },
  expected: [
    ...opened,
    'text: fine',
    'account-used 29 50',
    `finished [a] ${spent(1)} files=0`,
    'b waiting',
    'turn-opened message',
    'b read',
    'text: fine',
    `finished [b] ${spent(1)} files=0`,
    'c waiting',
    'turn-opened message',
    'c read',
    'text: fine',
    'account-used 31 50',
    `finished [c] ${spent(1)} files=0`,
  ],
  read: [A, B, C],
};
