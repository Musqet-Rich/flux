import { useState } from 'react';

import type { Words } from '../chat/chat-item.ts';
import { AskError } from '../connection/ask-error.ts';

export type ReadWhole = (id: string) => Promise<Uint8Array<ArrayBuffer>>;

export interface WholeText {
  text: string;
  // `cut`: there is more, which `load` brings.
  state: 'whole' | 'cut' | 'loading' | 'failed';
  code?: string | undefined;
  load: () => void;
  // All of it, which may have to be loaded for that. What is shown stays as it is.
  all: string | (() => Promise<string>);
}

// With the mark at the start that a file may have, as it was written.
const decoded = async (read: ReadWhole, id: string): Promise<string> =>
  new TextDecoder('utf-8', { ignoreBOM: true }).decode(await read(id));

// A text, and all of it once the operator asks for that.
export const useWholeText = ({ text, whole }: Words, read: ReadWhole): WholeText => {
  const [got, setGot] = useState<Pick<WholeText, 'state' | 'code'> & { text?: string }>({
    state: whole === undefined ? 'whole' : 'cut',
  });
  const load = async (id: string): Promise<void> => {
    setGot({ state: 'loading' });
    try {
      setGot({ state: 'whole', text: await decoded(read, id) });
    } catch (error) {
      setGot({ state: 'failed', code: error instanceof AskError ? error.code : 'unknown' });
    }
  };
  const shown = got.text ?? text;
  return {
    text: shown,
    all: whole === undefined || got.state === 'whole' ? shown : () => decoded(read, whole),
    state: got.state,
    code: got.code,
    load: () => {
      if (whole !== undefined && got.state !== 'loading') void load(whole);
    },
  };
};
