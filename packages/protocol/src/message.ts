import type { Attachment } from './fields.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { Reply } from './reply.ts';
import { reply } from './reply.ts';

// What somebody says to an agent, in a command, in the queue and as the first message of a session.
// Has text, or an attachment.
export interface Message {
  text: string;
  attachments?: Attachment[] | null | undefined;
  // The detail with the whole text, if it was cut to fit an entry. The owner never gives an agent
  // a cut message: it fetches this first, and until it has it the message waits.
  whole?: string | null | undefined;
  // What it answers. Only of a message that an app sends to a session that is there (`session.send`).
  reply?: Reply | null | undefined;
}

const { isShape, isMaybe } = guards;
const { isWords, isAttachments } = fields;

const hasShape = isShape<Message>({
  text: isWords,
  attachments: isAttachments,
  whole: isMaybe(ids.isRandom),
  reply: isMaybe(reply),
});
export const message: Guard<Message> = (value): value is Message =>
  hasShape(value) && (value.text !== '' || (value.attachments ?? []).length > 0);
