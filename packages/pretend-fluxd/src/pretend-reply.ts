// What the pretend agent does with a message, step by step.
export type Step = { do: 'tool'; name: string; title: string } | { do: 'say'; text: string };

export interface Reply {
  steps: readonly Step[];
  // How the session stands afterwards.
  why: 'question' | null;
}

const firstLine = (text: string): string => (text.split('\n')[0] ?? '').slice(0, 80);

export const pretendReply = (text: string): Reply => ({
  steps: [
    { do: 'say', text: 'I will look at that now.' },
    { do: 'tool', name: 'Read', title: 'src/lantern.ts' },
    { do: 'tool', name: 'Bash', title: 'npm test' },
    {
      do: 'say',
      text: `This is a pretend agent, so nothing was changed. You wrote: “${firstLine(text)}”`,
    },
  ],
  why: null,
});
