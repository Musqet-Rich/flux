import type { Requests } from '@flux/protocol';

import { AskError } from './ask-error.ts';

type Params = Requests['detail.get']['params'];
type Piece = Requests['detail.get']['result'];

const senseless = (text: string): AskError => AskError.own('bad_answer', text);

const bytesOf = (text: string): Uint8Array<ArrayBuffer> => {
  try {
    return Uint8Array.from(
      atob(text.replaceAll('-', '+').replaceAll('_', '/')),
      (one) => one.codePointAt(0) ?? 0,
    );
  } catch {
    throw senseless('a part of a detail cannot be decoded');
  }
};

// How often one that changes on the way is started again.
const restarts = 3;

// A detail, such as a long text or an attachment. A box gives one piece for each question, and the
// next one starts where it stopped, so a break costs no more than the piece on its way. If the size
// changes in between, it is not the same any more, and is started again from 0. If it is gone, so is
// what there was of it.
export const wholeDetail = async (
  ask: (params: Params) => Promise<Piece>,
  { sort, id }: Pick<Params, 'sort' | 'id'>,
): Promise<Uint8Array<ArrayBuffer>> => {
  const collect = async (left: number): Promise<Blob> => {
    const goOn = async (
      before: Uint8Array<ArrayBuffer>[],
      from: number,
      whole?: number,
    ): Promise<Blob> => {
      const { data, size } = await ask({ sort, id, from });
      if (whole !== undefined && size !== whole) {
        if (left === 0) throw senseless('a detail keeps changing');
        return collect(left - 1);
      }
      const piece = bytesOf(data);
      const has = from + piece.length;
      if (has > size) throw senseless('a detail is larger than it says');
      if (has === size) return new Blob([...before, piece]);
      if (piece.length === 0) throw senseless('a detail ended before its end');
      return goOn([...before, piece], has, size);
    };
    return goOn([], 0);
  };
  return new Uint8Array(await (await collect(restarts)).arrayBuffer());
};
