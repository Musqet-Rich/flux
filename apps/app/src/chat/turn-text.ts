import type { TurnEnded } from '@flux/protocol';

import { countOf } from './count-of.ts';

const ending = ({ how, reason }: TurnEnded): string | undefined => {
  switch (how) {
    case 'finished':
      return undefined;
    case 'stopped':
      return 'Stopped';
    case 'cut':
      return 'Its work was cut off';
    case 'failed':
      return typeof reason === 'string' ? `This turn failed (${reason})` : 'This turn failed';
    case 'out':
      return reason === 'service' ? 'The service could not be reached' : 'No account could be used';
    default:
      return how satisfies never;
  }
};

// What came of a turn. What the box does not say is left out, and is never shown as 0. The tools are
// a sum: the log does not say between which messages they were used, so the words name the turn.
const did = ({ tools, files }: TurnEnded): string | undefined => {
  const all = [
    typeof tools === 'number' && tools > 0 ? `used ${countOf(tools, 'tool')}` : undefined,
    typeof files === 'number' && files > 0 ? `changed ${countOf(files, 'file')}` : undefined,
  ].filter((part) => part !== undefined);
  return all.length === 0 ? undefined : `This turn ${all.join(' and ')}`;
};

// How it ended as well.
const whole = (turn: TurnEnded): string | undefined => {
  const parts = [ending(turn), did(turn)].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join('. ');
};

export const turnText = { did, whole };
