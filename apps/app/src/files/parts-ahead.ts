import type { Requests } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';

import { bytesOf } from '../connection/bytes-of.ts';
import type { ReadPart } from './file-so-far.ts';

type Answer = Requests['files.read']['result'];

export interface Piece extends Pick<Answer, 'size' | 'version'> {
  bytes: Uint8Array<ArrayBuffer>;
}

interface OnItsWay {
  from: number;
  answer: Promise<{ said: Answer; took: number }>;
}

// So many parts are asked for at a time at most: about 1 MB on the line, so that a message does not wait
// long behind them, and well below what the relay holds for one device.
const mostAhead = 4;
// In milliseconds. An answer that took longer than `slow` comes near to where it counts as none.
const [quick, slow] = [2000, 5000];

// Reads a file from one byte on, part after part, and has the next ones on their way already: as many as
// the line takes. The size and the version of each are as its box said them with it.
export class PartsAhead {
  readonly #read: ReadPart;
  #way: OnItsWay[] = [];
  // The first byte of the next one that is given, and of the next one that is asked for.
  #at: number;
  #asked: number;
  #size: number | undefined;
  #width = 1;
  // How much its box sends at a time. The first answer says it.
  #part = folderFiles.limits.part;

  constructor(read: ReadPart, from: number) {
    this.#read = read;
    this.#at = from;
    this.#asked = from;
  }

  async next(): Promise<Piece> {
    const [first = this.#ask(), ...rest] = this.#way;
    this.#way = [first, ...rest];
    this.#fill();
    const { said, took } = await first.answer;
    this.#way = this.#way.slice(1);
    const bytes = bytesOf(said.data);
    this.#at += bytes.length;
    this.#size = said.size;
    if (took < quick) this.#width = Math.min(mostAhead, this.#width + 1);
    if (took > slow) this.#width = Math.max(1, this.#width - 1);
    if (bytes.length > 0 && this.#at < said.size) this.#part = bytes.length;
    // It was not as long as the others were asked for.
    if ((this.#way[0]?.from ?? this.#at) !== this.#at) this.#way = [];
    if (this.#way.length === 0) this.#asked = this.#at;
    return { bytes, size: said.size, version: said.version };
  }

  // Before the first answer nobody knows how much there is.
  #fill(): void {
    while (this.#way.length < this.#width && this.#asked < (this.#size ?? 0)) {
      this.#way = [...this.#way, this.#ask()];
    }
  }

  #ask(): OnItsWay {
    const from = this.#asked;
    this.#asked += this.#part;
    const timed = async (): ReturnType<() => OnItsWay['answer']> => {
      const start = performance.now();
      const said = await this.#read(from);
      return { said, took: performance.now() - start };
    };
    const answer = timed();
    // Nobody may wait for it any more when it fails.
    answer.catch(() => {});
    return { from, answer };
  }
}
