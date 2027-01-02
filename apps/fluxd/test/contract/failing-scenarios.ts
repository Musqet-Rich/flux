import { accountScenario } from './account-scenario.ts';
import { A } from './message-ids.ts';
import type { Answer } from './pretend-server.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { opened, oneTurn } = scenarioParts;

const failing = (
  name: string,
  answer: Answer,
  end: readonly string[],
  more: Partial<Scenario> = {},
): Scenario => ({
  name,
  answerTo: () => answer,
  run: oneTurn,
  expected: [...opened, ...end],
  read: [A],
  ...more,
});

// Turns that end with an error of the server, and before them what it says as long as all is well.
export const failingScenarios: readonly Scenario[] = [
  accountScenario,
  failing('signed-out', { status: 401, error: 'authentication_error' }, [
    'out signed-out [a] files=0',
  ]),
  failing('refused', { status: 400, error: 'invalid_request_error' }, ['failed other [a] files=0']),
  failing('overloaded', { status: 529, error: 'overloaded_error' }, ['out service [a] files=0']),
  failing(
    'limit',
    {
      status: 429,
      error: 'rate_limit_error',
      headers: {
        'anthropic-ratelimit-unified-status': 'rejected',
        'anthropic-ratelimit-unified-representative-claim': 'five_hour',
        'anthropic-ratelimit-unified-reset': '1900000000',
        'anthropic-ratelimit-unified-5h-status': 'rejected',
        'anthropic-ratelimit-unified-5h-reset': '1900000000',
      },
    },
    ['out limit [a] files=0 until 1900000000000'],
    { signsInBy: 'CLAUDE_CODE_OAUTH_TOKEN' },
  ),
];
