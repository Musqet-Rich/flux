// A box with one file in its shared folder, which a test changes and takes away. Not a test itself.
import type { Requests } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';
import { clocks } from '@flux/pretend-fluxd';

import { AskError } from '../src/connection/ask-error.ts';
import type { ReadPart } from '../src/files/file-so-far.ts';

type Answer = Requests['files.read']['result'];

const base64 = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (one) => String.fromCodePoint(one)).join(''));

export const bytesOfLength = (length: number, by = 251): Uint8Array<ArrayBuffer> =>
  Uint8Array.from({ length }, (_, at) => at % by);

export class HandBoxFile {
  content: Uint8Array;
  version = 'v1';
  // How many bytes it sends at a time.
  part = folderFiles.limits.part;
  // How long it takes to answer, in milliseconds.
  delay = 100;
  // What it says instead, one after the other.
  readonly refusals: string[] = [];
  // From where on it was asked, and how many questions had no answer yet at the same time.
  readonly asked: number[] = [];
  most = 0;
  #open = 0;

  constructor(content: Uint8Array) {
    this.content = content;
  }

  readonly read: ReadPart = async (from) => {
    this.asked.push(from);
    this.#open += 1;
    this.most = Math.max(this.most, this.#open);
    const { promise, resolve } = Promise.withResolvers<true>();
    clocks.real.after(this.delay, () => {
      resolve(true);
    });
    await promise;
    this.#open -= 1;
    return this.#answer(from);
  };

  #answer(from: number): Answer {
    const code = this.refusals.shift();
    if (code !== undefined) throw new AskError({ code, text: code });
    const data = base64(this.content.subarray(from, from + this.part));
    return { data, size: this.content.length, version: this.version };
  }
}
