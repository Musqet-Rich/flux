// What a box says to an app that signs up for notifications. Not a test itself.
import type { ChannelMessage } from '@flux/protocol';

import { hello } from './line-world.ts';
import type { ScriptedBox } from './scripted-box.ts';

// A box with the push key 'k', which knows no address of whoever asks.
const answer: ScriptedBox['heard'] = (said, end) => {
  if (said.type === 'hello') void end.say(hello);
  if (said.type !== 'req' || said.method !== 'push.key') return;
  void end.say({ type: 'res', id: said.id, ok: true, result: { key: 'k', endpoint: null } });
};
const isTarget = (said: ChannelMessage): boolean =>
  said.type === 'req' && said.method === 'push.target';

export const pushAnswers = { answer, isTarget };
