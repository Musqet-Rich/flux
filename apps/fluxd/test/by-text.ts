import type { Script, Step } from '../src/agent/script.ts';

// Steps by the text of a message. One that is not named here ends its turn at once.
export const byText =
  (steps: Readonly<Record<string, readonly Step[]>>): Script =>
  (messages) =>
    messages.flatMap(({ text }) => steps[text] ?? []);
