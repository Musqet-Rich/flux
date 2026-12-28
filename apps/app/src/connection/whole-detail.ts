import type { Requests } from '@flux/protocol';

import { AskError } from './ask-error.ts';

type Params = Requests['detail.get']['params'];
type Piece = Requests['detail.get']['result'];

const bytesOf = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(
    atob(text.replaceAll('-', '+').replaceAll('_', '/')),
    (one) => one.codePointAt(0) ?? 0,
  );

const senseless = (text: string): AskError => AskError.own('bad_answer', text);

// A detail, such as a long text or an attachment. A box gives one piece for each question, and the
// next one starts where it stopped, so a break costs no more than the piece on its way.
export const wholeDetail = async (
  ask: (params: Params) => Promise<Piece>,
  { sort, id }: Pick<Params, 'sort' | 'id'>,
): Promise<Uint8Array<ArrayBuffer>> => {
  const collect = async (before: Uint8Array<ArrayBuffer>[], from: number): Promise<Blob> => {
    const { data, size } = await ask({ sort, id, from });
    const piece = bytesOf(data);
    const has = from + piece.length;
    if (has > size) throw senseless('a detail is larger than it says');
    if (has === size) return new Blob([...before, piece]);
    if (piece.length === 0) throw senseless('a detail ended before its end');
    return collect([...before, piece], has);
  };
  return new Uint8Array(await (await collect([], 0)).arrayBuffer());
};
