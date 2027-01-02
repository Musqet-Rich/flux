import type { Call } from '@flux/protocol';

import type { Greeted } from './greet-caller.ts';

// The hello proves nothing, so this holds nothing. The list goes once the box has shown that it holds
// its key (3-security, 2.3).
const first = JSON.stringify({ type: 'members', records: [], more: true });

// What the first message of this box comes to, which was called.
export const greetCalled = async (
  id: string,
  call: Call,
  data: Uint8Array<ArrayBuffer>,
): Promise<Greeted> => {
  const called = await call.finish(data);
  return called.type === 'secured'
    ? { type: 'member', id, channel: called.channel, first }
    : { type: 'refused' };
};
