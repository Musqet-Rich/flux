import { createInterface } from 'node:readline';

import { askYesNo } from '../terminal/ask-yes-no.ts';
import type { Typed } from '../terminal/drain-input.ts';

export interface PersonHere {
  readonly input: Typed;
  readonly output: NodeJS.WritableStream;
}

// Asks the person at this very terminal, as no fluxd may run any more that could. Without an answer it is
// a no.
export const askHere = async (
  { input, output }: PersonHere,
  question: string,
  how: typeof askYesNo = askYesNo,
): Promise<boolean> => {
  const lines = createInterface({ input, output });
  const gone = new AbortController();
  lines.once('close', () => {
    gone.abort();
  });
  try {
    return await how(
      {
        say: () => {},
        ask: (text) => {
          const { promise, resolve } = Promise.withResolvers<string | undefined>();
          const answer: (line?: string) => void = resolve;
          if (gone.signal.aborted) answer();
          else lines.question(text, answer);
          gone.signal.addEventListener('abort', () => {
            answer();
          });
          return promise;
        },
        gone: gone.signal,
      },
      question,
    );
  } finally {
    lines.close();
  }
};
