import type { TurnHow } from '@flux/protocol';

// What the pretend agent does with a message, step by step.
export type Step =
  | { do: 'tool'; name: string; title: string }
  | { do: 'say'; text: string }
  // It gives the person a file.
  | { do: 'give'; name: string; note: string; text: string };

export interface Reply {
  steps: readonly Step[];
  // How the turn ends, and how the session stands afterwards.
  how: TurnHow;
  why: 'question' | 'failed' | null;
  // Buttons under the question.
  choices?: string[];
}

const firstLine = (text: string): string => (text.split('\n')[0] ?? '').slice(0, 80);

const steps: readonly Step[] = [
  { do: 'say', text: 'I will look at that now.' },
  { do: 'tool', name: 'Read', title: 'src/lantern.ts' },
  { do: 'tool', name: 'Bash', title: 'npm test' },
];

const longSteps = Array.from({ length: 100 }, (_, at): Step[] => [
  { do: 'tool', name: 'Read', title: `src/part-${String(at + 1)}.ts` },
  { do: 'say', text: `Part ${String(at + 1)} of 100 is right. On to the next one.` },
]).flat();

// One of each thing a reply can be formatted with.
const formatted = `## The steps

They are **tried** on a *copy*, see [the guide](https://example.invalid/guide) or docs/backups.md.

1. See which backups you have.
\`\`\`sh
lantern list --newest 5
\`\`\`
1. Restore the one you want into an \`empty\` folder.
   - [x] made on a copy
   - [ ] made on the real one

---

And the same for the wiki:

\`\`\`\`markdown
Restore into an empty folder, and then look at the result before you put it in the place of the old one:

\`\`\`sh
lantern restore --to ./restored
\`\`\`
\`\`\`\`

| Size | Time | Files | What was looked at after it had been restored |
| --- | ---: | ---: | --- |
| 10 GB | 40 s | 1,204 | Every file, one after the other |
| 100 GB | 6 min | 18,310 | A tenth of them &amp; the newest |

> It is the *first* time that takes long.`;

const report: Step = {
  do: 'give',
  name: 'totals.md',
  note: 'The totals, step by step',
  text: `# Totals\n\n${'Each step takes less time than before. '.repeat(4000)}\n`,
};

const has = (text: string, word: string): boolean =>
  text.toLowerCase().split(/\W+/u).includes(word);

// A word in the message chooses what happens, so that a screen or a check can have it on request.
export const pretendReply = (text: string): Reply => {
  if (has(text, 'question')) {
    const question = 'There are two ways to do this. Which one shall I take?';
    return {
      steps: [...steps, { do: 'say', text: question }],
      how: 'finished',
      why: 'question',
      choices: ['The quick one', 'The thorough one'],
    };
  }
  if (has(text, 'fail')) return { steps, how: 'failed', why: 'failed' };
  if (has(text, 'format')) {
    return { steps: [{ do: 'say', text: formatted }], how: 'finished', why: null };
  }
  if (has(text, 'give')) {
    const said = 'It is made up, but you can open it.';
    return { steps: [report, { do: 'say', text: said }], how: 'finished', why: null };
  }
  if (has(text, 'long')) return { steps: longSteps, how: 'finished', why: null };
  const last = `This is a pretend agent, so nothing was changed. You wrote: “${firstLine(text)}”`;
  return { steps: [...steps, { do: 'say', text: last }], how: 'finished', why: null };
};
