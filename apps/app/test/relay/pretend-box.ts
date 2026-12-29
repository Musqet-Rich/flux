// A box at the relay with the pretend fluxd behind it: real lines, and invented sessions. Not a test
// itself.
import type { OpenLine, PretendFluxd } from '@flux/pretend-fluxd';

import type { BoxEnd } from '../box-end.ts';
import type { ScriptedBox } from '../scripted-box.ts';

export const answerWith = (box: ScriptedBox, fluxd: PretendFluxd): void => {
  const lines = new WeakMap<BoxEnd, OpenLine>();
  box.heard = (message, end) => {
    if (message.type === 'members') return;
    let line = lines.get(end);
    if (line === undefined) {
      line = fluxd.open({
        frame: (frame) => void end.say(frame),
        closed: () => {
          end.end();
        },
      });
      lines.set(end, line);
    }
    line.send(message);
  };
};
