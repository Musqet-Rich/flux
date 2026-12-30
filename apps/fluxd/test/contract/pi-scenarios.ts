// What Flux relies on Pi for, one case each. `expected` is what the session runner is to see. The same
// list runs with the recordings, in every test run, and with a real Pi, by hand: see pi.ts. A small
// model gives the answers, so each asks for one that it can hardly get wrong.
import { A, B, C } from './message-ids.ts';
import type { Running } from '../running-agent.ts';
import type { PiScenario } from './pi-scenario.ts';
import { quietPiScenarios } from './quiet-pi-scenarios.ts';

const run = (command: string): string =>
  `Run exactly this with the bash tool, once: ${command} Then answer with only the word done.`;
const opened = ['model ollama/qwen3.5:4b', 'a waiting', 'turn-opened message', 'a read'];

const untilRead = async (next: Running['next'], id: string): Promise<void> => {
  const message = await next('message');
  if (message.id !== id || message.state !== 'read') await untilRead(next, id);
};

export const piScenarios: readonly PiScenario[] = [
  ...quietPiScenarios,
  {
    name: 'turns',
    asksModel: true,
    files: { 'notes.txt': 'The word is walnut.\n' },
    run: async ({ session, next }) => {
      const read =
        'Read notes.txt with the read tool. Then answer with only the word that is in it.';
      session.send({ id: A, text: read });
      await next('turn-ended');
      const write = 'Write the word plum into plum.txt with the write tool. Then say only: done';
      session.send({ id: B, text: write });
      await next('turn-ended');
      const { size, window } = await session.contextSize();
      return [size > 0, window, await session.takeUsage()];
    },
    // In another folder, which Pi would begin an empty session in.
    resumed: async ({ session, next }) => {
      const text = 'Which word was in notes.txt? Answer with only that word, and use no tool.';
      session.send({ id: C, text });
      await next('turn-ended');
      return session.send({ id: A, text: 'once more' });
    },
    expected: [
      ...opened,
      'tool-started read',
      'tool-ended: The word is walnut.',
      'text: walnut',
      'finished [a] files=0',
      'b waiting',
      'turn-opened message',
      'b read',
      'tool-started write',
      'tool-ended: Successfully wrote to plum.txt',
      'text: done',
      'finished [b] files=1',
      'gave [true,32768,[]]',
      'model ollama/qwen3.5:4b',
      'c waiting',
      'turn-opened message',
      'c read',
      'text: walnut',
      'finished [c] files=0',
      'gave "repeat"',
    ],
    read: [A, B, C],
  },
  {
    // One was just taken, and the one behind it can still be taken back. For the moments in between,
    // which no recording hits twice, see pi-queue.test.ts.
    name: 'taken',
    asksModel: true,
    run: async ({ session, next }) => {
      session.send({ id: A, text: run('sleep 3; echo ready.') });
      await next('tool-started');
      session.send({
        id: B,
        text: 'Use no more tools. Answer with only the word plum, and not with done.',
      });
      session.send({ id: C, text: 'Say pear as well.' });
      await untilRead(next, B);
      const [taken, held] = await Promise.all([session.cancel(B), session.cancel(C)]);
      await next('turn-ended');
      return [taken, held];
    },
    expected: [
      ...opened,
      'tool-started bash',
      'b waiting',
      'c waiting',
      'tool-ended: ready.',
      'b read',
      'c dropped',
      'text: plum',
      'finished [a b] files=0',
      'gave [false,true]',
    ],
    read: [A, B],
  },
  {
    name: 'stop',
    asksModel: true,
    run: async ({ session, next }) => {
      session.send({ id: A, text: run('sleep 60; echo ready.') });
      await next('tool-started');
      session.send({ id: B, text: 'Say plum.' });
      await session.stop();
      await next('turn-ended');
      session.send({ id: C, text: 'Answer with only the word fine, and use no tool.' });
      await next('turn-ended');
    },
    expected: [
      ...opened,
      'tool-started bash',
      'b waiting',
      'b dropped',
      'tool-ended failed: Command aborted',
      'stopped [a] files=0',
      'c waiting',
      'turn-opened message',
      'c read',
      'text: fine',
      'finished [c] files=0',
    ],
    read: [A, C],
  },
  {
    // What was read is told from the history alone, and what waited is given again.
    name: 'killed',
    asksModel: true,
    run: async ({ session, next }, kill) => {
      session.send({ id: A, text: run('sleep 20; echo ready.') });
      await next('tool-started');
      session.send({ id: B, text: 'Answer with only the word plum, and use no tool.' });
      await session.contextSize();
      kill();
      await next('turn-ended');
    },
    resumed: async ({ session, next }) => {
      const again = session.send({ id: A, text: 'once more' });
      session.send({ id: B, text: 'Answer with only the word plum, and use no tool.' });
      await next('turn-ended');
      return again;
    },
    expected: [
      ...opened,
      'tool-started bash',
      'b waiting',
      'exited died signal SIGKILL',
      'model ollama/qwen3.5:4b',
      'b waiting',
      'turn-opened message',
      'b read',
      'text: plum',
      'finished [b] files=0',
      'gave "repeat"',
    ],
    read: [A, B],
  },
  {
    name: 'tools',
    asksModel: true,
    start: {
      tools: {
        list: [
          {
            name: 'flux_open',
            about: 'Opens a piece of work for another agent. Returns its number.',
            input: {
              type: 'object',
              properties: { title: { type: 'string', description: 'What the work is called' } },
              required: ['title'],
              additionalProperties: false,
            },
          },
        ],
        call: (name, input) =>
          Promise.resolve(
            JSON.stringify({ name, input }) === '{"name":"flux_open","input":{"title":"walnut"}}'
              ? { text: 'Number 41.', failed: false }
              : { text: 'No more work may be opened.', failed: true },
          ),
      },
    },
    run: async ({ session, next }) => {
      const first =
        'Call the tool flux_open once, with the title walnut. Then say only the number, with no full stop.';
      session.send({ id: A, text: first });
      await next('turn-ended');
      const second =
        'Call the tool flux_open once, with the title pear. It fails, and that is fine. Then say only: over';
      session.send({ id: B, text: second });
      await next('turn-ended');
    },
    expected: [
      ...opened,
      'tool-started flux_open',
      'tool-ended: Number 41.',
      'text: 41',
      'finished [a] files=0',
      'b waiting',
      'turn-opened message',
      'b read',
      'tool-started flux_open',
      'tool-ended failed: No more work may be opened.',
      'text: over',
      'finished [b] files=0',
    ],
    read: [A, B],
  },
];
