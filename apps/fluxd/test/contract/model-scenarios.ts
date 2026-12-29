import type { AgentEvent } from '../../src/agent/agent.ts';
import { A } from './message-ids.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { shell, opened, spent } = scenarioParts;

// Another one with each version, but always one of that name.
const family = (model: string | null | undefined): string =>
  /sonnet|haiku|opus/u.exec(model ?? '')?.[0] ?? 'another';

const answering = (events: readonly AgentEvent[]): string[] =>
  events.flatMap((event) => (event.kind === 'answering' ? [family(event.model)] : []));

export const modelScenarios: readonly Scenario[] = [
  {
    // It lists what a person can choose, and takes another model in the middle of a turn: the
    // request after the tool goes to that one.
    name: 'models',
    answerTo: ({ result }) => (result ? { say: 'done' } : shell('sleep 1; echo made')),
    run: async ({ session, events, next }) => {
      const { version, models } = session.offers;
      const haiku = models.find(({ id }) => id === 'haiku');
      session.send({ id: A, text: 'MARK-one' });
      await next('tool-started');
      const isSet = await session.setModel('haiku');
      await next('turn-ended');
      await session.setEffort('high');
      await session.setEffort(null);
      await session.setModel('default');
      return [
        typeof version,
        models.some(({ id }) => id === 'default'),
        family(haiku?.runs),
        haiku?.efforts.includes('low'),
        isSet,
        ...answering(events),
      ];
    },
    expected: [
      ...opened,
      'tool-started Bash',
      'tool-ended: made',
      'text: done',
      `finished [a] ${spent(1)} ${spent(1, 7)} files=0`,
      'gave ["string",true,"haiku",true,"set","sonnet","haiku"]',
    ],
    read: [A],
  },
];
