import { A, B, C } from './message-ids.ts';
import type { PiScenario } from './pi-scenario.ts';

// Nothing listens there, and Pi tries only once more.
const away = {
  settings: { retry: { enabled: true, maxRetries: 1, baseDelayMs: 10 } },
  models: {
    providers: {
      ollama: {
        baseUrl: 'http://127.0.0.1:9/v1',
        api: 'openai-completions',
        apiKey: 'none',
        models: [{ id: 'qwen3.5:4b', contextWindow: 32_768, maxTokens: 4096 }],
      },
    },
  },
};
const failed = 'out service [a] files=0';

// Those that need no model to answer.
export const quietPiScenarios: readonly PiScenario[] = [
  {
    // It tries again by itself, and that is still the one turn.
    name: 'away',
    asksModel: false,
    ...away,
    run: async ({ session, next }) => {
      session.send({ id: A, text: 'Hello' });
      await next('turn-ended');
    },
    expected: ['model ollama/qwen3.5:4b', 'a waiting', 'turn-opened message', 'a read', failed],
    read: [A],
  },
  {
    // The person has set up no model, so Pi takes no message.
    name: 'no-model',
    asksModel: false,
    models: null,
    start: { model: 'default' },
    run: async ({ session, next }) => {
      session.send({ id: A, text: 'Hello' });
      await next('turn-ended');
      return session.offers;
    },
    expected: [
      'a waiting',
      'turn-opened message',
      'a read',
      'failed other [a] files=0',
      'gave {"models":[]}',
    ],
    read: [A],
  },
  {
    // A template and a command of the person's own. The command asks something, and nobody is there.
    name: 'commands',
    asksModel: false,
    settings: { retry: { enabled: false } },
    models: away.models,
    set: {
      'prompts/fruit.md': 'Say the word $1 twice.\n',
      'extensions/ask.ts': `export default (pi: any) => {
  pi.registerCommand('ask', {
    description: 'Asks something',
    handler: async (args: string, context: any) => {
      await context.ui.confirm('Really?', 'Nobody is there.');
    },
  });
};
`,
    },
    run: async ({ session, next }) => {
      session.send({ id: A, text: '/fruit plum' });
      await next('turn-ended');
      session.send({ id: B, text: '/ask' });
      await next('turn-ended');
      session.send({ id: C, text: '/no-command of anybody' });
      await next('turn-ended');
    },
    expected: [
      'model ollama/qwen3.5:4b',
      'a waiting',
      'turn-opened message',
      'a read',
      failed,
      'b waiting',
      'turn-opened message',
      'b read',
      'finished [b] files=0',
      'c waiting',
      'turn-opened message',
      'c read',
      'out service [c] files=0',
    ],
    read: [A, B, C],
  },
  {
    name: 'choices',
    asksModel: false,
    start: { model: 'default', effort: 'low' },
    run: async ({ session }) => {
      const { models } = session.offers;
      await session.setModel('ollama/gemma4:latest');
      await session.setEffort('high');
      await session.setEffort(null);
      const refused = await Promise.allSettled([
        session.setModel('ollama/nothing'),
        session.setEffort('max'),
      ]);
      await session.setModel('default');
      return [
        models.map(({ id, efforts }) => `${id}: ${efforts.join(' ')}`),
        refused.map(({ status }) => status),
        await session.compact('Keep the word walnut.'),
      ];
    },
    expected: [
      'model ollama/qwen3.5:4b',
      'model ollama/gemma4:latest',
      'model ollama/qwen3.5:4b',
      `gave ${JSON.stringify([
        ['default', 'ollama/qwen3.5:4b', 'ollama/gemma4:latest'].map(
          (id) => `${id}: off minimal low medium high`,
        ),
        ['rejected', 'rejected'],
        { ok: false, reason: 'Nothing to compact (session too small)' },
      ])}`,
    ],
    read: [],
  },
];
