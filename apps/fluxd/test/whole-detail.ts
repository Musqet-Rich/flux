import type { ToolDetail } from '@flux/protocol';
import { toolDetails } from '@flux/protocol';

import type { Details } from '../src/details/details.ts';

type Reads = Pick<Details, 'piece'>;

// All of it, piece by piece, as an app asks for it. Nothing if it is not there.
export const wholeDetail = (
  details: Reads,
  sort: 'tools' | 'text',
  id: string,
): string | undefined => {
  const pieces: Buffer[] = [];
  for (let from = 0, size = 1; from < size;) {
    const piece = details.piece(sort, id, from);
    if (piece === undefined) return undefined;
    const bytes = Buffer.from(piece.data, 'base64url');
    pieces.push(bytes);
    ({ size } = piece);
    if (bytes.length === 0) break;
    from += bytes.length;
  }
  return Buffer.concat(pieces).toString();
};

export const toolsIn = (details: Reads, turn: string): ToolDetail[] => {
  const reading = toolDetails.read(wholeDetail(details, 'tools', turn));
  return reading.ok ? reading.value : [];
};
