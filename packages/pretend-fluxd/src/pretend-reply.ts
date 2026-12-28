import type { TurnHow } from '@flux/protocol';

// What the pretend agent does with a message, step by step.
export type Step = { do: 'tool'; name: string; title: string } | { do: 'say'; text: string };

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
  if (has(text, 'long')) return { steps: longSteps, how: 'finished', why: null };
  const last = `This is a pretend agent, so nothing was changed. You wrote: “${firstLine(text)}”`;
  return { steps: [...steps, { do: 'say', text: last }], how: 'finished', why: null };
};
