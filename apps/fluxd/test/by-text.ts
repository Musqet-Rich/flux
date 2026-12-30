import type { Script, Step } from '../src/agent/script.ts';

// What was written, without what Flux puts in front of it.
export const ownText = (text: string): string => text.split('\n\n').at(-1) ?? '';

// Steps by the text of a message. One that is not named here ends its turn at once.
export const byText =
  (steps: Readonly<Record<string, readonly Step[]>>): Script =>
  (messages) =>
    messages.flatMap(({ text }) => steps[text] ?? steps[ownText(text)] ?? []);
