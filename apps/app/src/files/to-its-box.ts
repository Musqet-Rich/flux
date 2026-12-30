import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { PutPart } from './uploads.ts';

// Puts a part only while the app is connected to the box that is to have it, and else fails with
// `elsewhere`. Another box would take the file, and its message would wait for it for ever.
export const toItsBox = ({
  now,
  watch,
  putPart,
}: Pick<Connection, 'now' | 'watch' | 'putPart'>): PutPart => {
  const isElsewhere = (box: string | undefined): boolean => {
    const line = now();
    if (box === undefined || line.state !== 'ready') return false;
    return line.box !== undefined && line.box !== box;
  };
  return async (part, box) => {
    const { promise: moved, reject } = Promise.withResolvers<never>();
    const look = (): void => {
      if (isElsewhere(box)) reject(AskError.own('elsewhere', 'the app is at another box'));
    };
    const leave = watch(look);
    look();
    try {
      return await (isElsewhere(box) ? moved : Promise.race([putPart(part), moved]));
    } finally {
      leave();
    }
  };
};
