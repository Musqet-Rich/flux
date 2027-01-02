import { leaveProgram } from './leave-program.ts';

// What the scripted agent makes of a message, by its first word. It may say the rest only once `letGo` of
// `made-up-box.ts` was used, as a turn ends while nobody touches the page.
export interface Work {
  // It begins with this, and says the rest only once it is stopped, or once another message comes. `in a tool`:
  // a command of its own runs until the box lets it end, and what came meanwhile is read in the same turn.
  begins?: 'until it is stopped' | 'until the next message' | 'until the box lets it' | 'in a tool';
  says: string;
  // A file that it writes before it answers, in its folder.
  writes?: { name: string; text: string };
  // Files that it writes after that one, with next to nothing in them.
  thenWrites?: readonly string[];
  // Whether it gives that file to the person, by the tool of Flux, before it answers.
  isGiven?: boolean;
  // Its account is used up, so it does nothing.
  isOut?: boolean;
  // What it says before that, each a message of its own.
  before?: readonly string[];
}

const report = `# Report

It has **two** parts:

- the first one
- the second one

| Part | State |
|---|---|
| one | done |

\`\`\`sh
echo made up
\`\`\``;

const works: Record<string, (text: string) => Work> = {
  wait: (text) => ({ begins: 'until it is stopped', says: `begun: ${text}` }),
  work: (text) => ({ begins: 'until the next message', says: `begun: ${text}` }),
  build: (text) => ({ begins: 'in a tool', says: `done: ${text}` }),
  limit: () => ({ says: "You've hit your limit.", isOut: true }),
  show: () => ({ says: report }),
  leave: () => ({
    begins: 'until it is stopped',
    says: `begun: process ${leaveProgram()}, which goes on`,
  }),
  ask: () => ({ says: 'It can be red or blue. Which one do you want?' }),
  count: () => ({
    says: 'That was all.',
    before: Array.from({ length: 80 }, (_, at) => `number ${at + 1}`),
  }),
  table: () => ({
    says: 'I sent you the table.',
    writes: { name: 'planets.csv', text: 'planet,moons\nMars,2\nJupiter,97\n' },
    isGiven: true,
  }),
  note: () => ({
    begins: 'until the box lets it',
    says: 'It is in notes.txt.',
    writes: { name: 'notes.txt', text: 'a line of the notes\n'.repeat(60) },
    // So many that the end of the chat is far below the first.
    thenWrites: Array.from({ length: 20 }, (_, at) => `part-${at + 1}.txt`),
  }),
  write: () => ({ says: 'It is in made.txt.', writes: { name: 'made.txt', text: 'one\ntwo\n' } }),
};

export const workOf = (text: string): Work =>
  works[/^\w+/u.exec(text)?.[0] ?? '']?.(text) ?? { says: `re: ${text}` };
