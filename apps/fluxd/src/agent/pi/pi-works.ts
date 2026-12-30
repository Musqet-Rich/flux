import { PiChoice } from './pi-choice.ts';
import { type PiMessages, piMessages } from './pi-messages.ts';
import { piNotes } from './pi-notes.ts';
import { piQuestions } from './pi-questions.ts';
import { PiQueue } from './pi-queue.ts';
import { type PiRequests, piRequests } from './pi-requests.ts';
import type { PiSessionParts } from './pi-session.ts';
import { PiStream } from './pi-stream.ts';

export interface PiWorks {
  readonly requests: PiRequests;
  readonly messages: PiMessages;
  readonly stream: PiStream;
  readonly choice: PiChoice;
  readonly queue: PiQueue;
  readonly asked: ReturnType<typeof piQuestions>;
}

// What a session is made of.
export const piWorks = ({
  process,
  given,
  emit,
  log,
  start,
}: Pick<PiSessionParts, 'process' | 'given' | 'emit' | 'log' | 'start'>): PiWorks => {
  const requests = piRequests(process.write);
  const messages = piMessages();
  const stream = new PiStream({ messages, emit, log, notes: piNotes(given, log) });
  return {
    requests,
    messages,
    stream,
    choice: new PiChoice(requests.ask, stream),
    queue: new PiQueue({ ask: requests.ask, messages, stream }),
    asked: piQuestions(process.write, start.tools),
  };
};
