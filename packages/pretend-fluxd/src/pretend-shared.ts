import type { SentFile } from '@flux/protocol';

import type { MadeUpFile } from './made-up-files.ts';
import { madeUpShared } from './made-up-shared.ts';

// The folder that all sessions of a box share. Here it is one for all boxes, for as long as the page is
// open.
export class PretendShared {
  readonly #files: MadeUpFile[] = [...madeUpShared];

  all(): readonly MadeUpFile[] {
    return this.#files;
  }

  // Puts in what an agent gives the person, under the first name that is free.
  give(name: string, content: Uint8Array): Pick<SentFile, 'name' | 'path' | 'size' | 'version'> {
    const path = this.#freeName(name);
    this.#files.push({ path, type: 'file', size: content.length, content });
    return { name: path, path, size: content.length, version: 'made-up' };
  }

  #freeName(name: string, turn = 1): string {
    const [, start = name, end = ''] = /^(.+)(\.[^.]+)$/u.exec(name) ?? [];
    const free = turn === 1 ? name : `${start} ${String(turn)}${end}`;
    return this.#files.some(({ path }) => path === free) ? this.#freeName(name, turn + 1) : free;
  }
}
