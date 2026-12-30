import type { Message } from '@flux/protocol';

import type { RunningBox } from './start-box.ts';

// Sends a session what it is only to know, as this session or else as the operator. Gives back its id.
export const letKnow = (
  box: RunningBox,
  session: string,
  text: string,
  { by, attachments }: { readonly by?: string } & Pick<Message, 'attachments'> = {},
): string =>
  box.command(
    'session.send',
    { message: { text, ...(attachments && { attachments }) }, mode: 'queue', onlyToKnow: true },
    { to: session, ...(by !== undefined && { by: `session:${by}`, term: 1 }) },
  );
