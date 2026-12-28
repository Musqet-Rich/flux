import type { DoorMessage } from './door-message.ts';
import { doorMessage } from './door-message.ts';
import { guards } from './guards.ts';
import { limits } from './limits.ts';
import type { Reading } from './read-json.ts';
import { readJson } from './read-json.ts';

// Everything inside the encrypted channel. A type the reader does not know is ignored.
export type ChannelMessage = DoorMessage | { type: 'unknown' };

export const channelMessage = (input: unknown): Reading<ChannelMessage> => {
  const json = readJson(input, limits.message);
  if (!json.ok) return json;
  const { data } = json.value;
  const door = doorMessage.read(data);
  if (door !== undefined) return { ok: true, value: door };
  if (
    !guards.isRecord(data) ||
    typeof data['type'] !== 'string' ||
    doorMessage.claims(data['type'])
  ) {
    return { ok: false, refusal: 'bad_shape' };
  }
  return { ok: true, value: { type: 'unknown' } };
};
