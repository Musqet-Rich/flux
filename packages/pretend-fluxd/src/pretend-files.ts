import type { Attachment, FrameError, Requests } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';

import { bytesOf } from './bytes-of.ts';
import { madeUpSent } from './made-up-sent.ts';
import { pieceOf } from './piece-of.ts';

type Part = Requests['attachment.put']['params'];

interface Kept {
  size: number;
  bytes: Uint8Array;
}

const no = (code: string, text: string): { error: FrameError } => ({ error: { code, text } });

// The files that came with messages, by the rules of a real box (2-messages-versions, 2.4). It keeps
// all of them, as long as the page is open.
export class PretendFiles {
  // Those that agents gave the person before are here too.
  readonly #all = new Map<string, Kept>(
    madeUpSent.flatMap(({ file: { id }, content: bytes }) =>
      bytes === undefined ? [] : [[id, { size: bytes.length, bytes }]],
    ),
  );
  readonly #isWhole: () => void;

  // `isWhole` is called whenever one is.
  constructor(isWhole: () => void) {
    this.#isWhole = isWhole;
  }

  put({ id, from, data, size }: Part): { parts: { has: number }[] } | { error: FrameError } {
    const bytes = bytesOf(data);
    if (size > attachmentLimits.file || bytes.length > attachmentLimits.part) {
      return no('bad_request', 'that is too large');
    }
    if (from + bytes.length > size) return no('bad_request', 'this part is too long');
    const known = this.#all.get(id);
    if (known && known.size !== size && known.bytes.length === known.size) {
      return no('bad_request', 'this file is here already, and has another size');
    }
    const kept = known?.size === size ? known.bytes : new Uint8Array();
    const isNews = from <= kept.length && from + bytes.length > kept.length;
    if (!isNews && size > 0) return { parts: [{ has: known?.size === size ? kept.length : 0 }] };
    const now = new Uint8Array([...kept.subarray(0, from), ...bytes]);
    this.#all.set(id, { size, bytes: now });
    if (now.length === size) this.#isWhole();
    return { parts: [{ has: now.length }] };
  }

  // One that an agent gives the person.
  keep(id: string, bytes: Uint8Array): void {
    this.#all.set(id, { size: bytes.length, bytes });
  }

  piece(id: string, from: number): ReturnType<typeof pieceOf> | undefined {
    const one = this.#all.get(id);
    return one?.bytes.length === one?.size && one ? pieceOf(one.bytes, from) : undefined;
  }

  has({ id, size }: Attachment): boolean {
    const one = this.#all.get(id);
    return one?.size === size && one.bytes.length === size;
  }
}
