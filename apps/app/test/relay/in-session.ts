// An app in the middle of its work, on a box with invented sessions. Not a test itself.
import { clocks, pretendFluxd } from '@flux/pretend-fluxd';
import { entryKinds } from '@flux/protocol';

import type { Connection } from '../../src/connection/connection.ts';
import type { SessionView } from '../../src/connection/live-session.ts';
import { newSession } from '../made-up.ts';
import { reached } from '../reached.ts';
import type { AppAtRelay } from './app-at-relay.ts';
import { connect } from './connect.ts';
import { answerWith } from './pretend-box.ts';

// What the operator said, in the order the app has it.
export const saidIn = ({ entries }: SessionView): string[] =>
  entries.flatMap((one) =>
    entryKinds.understands(one) && one.kind === 'msg.user' ? [one.body.text] : [],
  );

// What the agent has said there, in the same way.
export const answersIn = ({ entries }: SessionView): string[] =>
  entries.flatMap((one) =>
    entryKinds.understands(one) && one.kind === 'msg.agent' ? [one.body.text] : [],
  );

// An app with a session open. It does not wait between two tries.
export const inSession = async (
  made: AppAtRelay,
): Promise<{ connection: Connection; session: string }> => {
  answerWith(made.box, pretendFluxd({ pace: 1, clock: clocks.real }));
  const connection = connect(await made.tab());
  connection.watch(() => {
    queueMicrotask(connection.tryNow);
  });
  await reached(connection.boxes, ({ boxes }) => boxes.length > 0);
  const idOf = newSession(connection);
  await reached(connection.commands, (all) => all.length === 0);
  return { connection, session: idOf() };
};
