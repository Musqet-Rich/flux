import type { Frame } from '@flux/protocol';
import { rcFormat, topics } from '@flux/protocol';

import type { Copier } from '../log/copier.ts';
import type { LogStore } from '../log/log-store.ts';
import type { TryAgain } from '../log/try-again.ts';
import type { Answering, MemberLine, Serve } from './member-line.ts';
import type { ReachedBoxes } from './reached-boxes.ts';

export interface HearBoxOptions {
  readonly store: Pick<LogStore, 'met'>;
  readonly boxes: ReachedBoxes;
  readonly copying: Pick<Copier, 'answered' | 'told'>;
  readonly again: Pick<TryAgain, 'unlessFull'>;
}

type Said<T extends Frame['type']> = Extract<Frame, { type: T }>;

const bothGone = (boxes: ReachedBoxes, line: MemberLine, answering: Answering): void => {
  try {
    boxes.remove(line);
  } finally {
    answering.gone();
  }
};

// Hears what comes on the lines of other full boxes, as far as it is about the log, beside whoever answers
// them.
export const hearBox = ({
  store,
  boxes,
  copying,
  again,
}: HearBoxOptions): ((serve: Serve) => Serve) => {
  const hello = (line: MemberLine, said: Said<'hello'>): void => {
    if (said.rcFormat !== rcFormat) return;
    // Before anything that it wrote is read.
    again.unlessFull(() => {
      store.met(line.id, said.clock);
    });
    // One of an older version does not know the questions. On one line that does not change.
    if (said.features.includes('boxes')) boxes.add(line);
  };
  const answer = (line: MemberLine, said: Said<'res'>): void => {
    const ask = boxes.answerTo(line, said.id);
    if (ask === undefined) return;
    again.unlessFull(() => {
      copying.answered(line.id, ask, said.ok ? said.result : undefined);
    });
  };
  const live = (line: MemberLine, { topic, data }: Said<'live'>): void => {
    if (!boxes.isOn(line) || topic !== 'entries' || !topics.understands(topic, data)) return;
    again.unlessFull(() => {
      copying.told(line.id, data.entries);
    });
  };
  const hear = (line: MemberLine, frame: Frame): void => {
    if (frame.type === 'hello') hello(line, frame);
    else if (frame.type === 'res') answer(line, frame);
    else if (frame.type === 'live') live(line, frame);
  };
  return (serve) => (line) => {
    const answering = serve(line);
    if (line.type !== 'full') return answering;
    return {
      frame: (frame) => {
        answering.frame(frame);
        hear(line, frame);
      },
      gone: () => {
        bothGone(boxes, line, answering);
      },
    };
  };
};
