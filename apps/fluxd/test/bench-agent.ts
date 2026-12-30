import { setTimeout as pause } from 'node:timers/promises';

import type { Agent } from '../src/agent/agent.ts';
import type { Step } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { wordByWord } from './word-by-word.ts';

export const long = 'Take a long while';
export const give = 'Give me the long one';

// In ms. About as fast as a real agent writes. Flat out, a slow machine could not send it all, and a
// line on which too much waits is closed.
const pace = 25;

// One piece of text and one tool. The waits begin only once their step is reached.
const round: readonly Step[] = [
  { do: 'say', text: 'I am looking at one more file of the many that there are.' },
  {
    do: 'wait',
    get until() {
      return pause(pace);
    },
  },
  {
    do: 'tool',
    tool: 'Read',
    output: 'a file',
    get until() {
      return pause(pace);
    },
  },
];

const answer = (messages: readonly { text: string }[]): string =>
  messages.some(({ text }) => text.includes('question'))
    ? 'There are two ways. Which one shall I take?'
    : `Here is an answer to ${String(messages.length)}.`;

const giving: Step = {
  do: 'call',
  tool: 'flux_send_file',
  input: { path: 'src/long.txt', note: 'A long one' },
};

// What the shared checks want of an agent: on `long` it writes and uses tools by turns until it is
// stopped, on `give` it gives the person a file of `changedRepo`, one with "question" it answers with
// a question, and any other message it answers.
export const benchAgent = (): Agent =>
  wordByWord(
    scriptedAgent((messages) =>
      messages.some(({ text }) => text === long)
        ? Array.from({ length: 5000 }, () => round).flat()
        : [
            ...(messages.some(({ text }) => text === give) ? [giving] : []),
            { do: 'say', text: answer(messages) },
          ],
    ),
  );
