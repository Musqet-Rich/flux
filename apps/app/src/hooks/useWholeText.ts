import { useState } from 'react';

import type { Words } from '../chat/chat-items.ts';
import { AskError } from '../connection/ask-error.ts';

export type ReadWhole = (id: string) => Promise<Uint8Array<ArrayBuffer>>;

export interface WholeText {
  text: string;
  // `cut`: there is more, which `load` brings.
  state: 'whole' | 'cut' | 'loading' | 'failed';
  code?: string | undefined;
  load: () => void;
}

// A text, and all of it once the operator asks for that.
export const useWholeText = ({ text, whole }: Words, read: ReadWhole): WholeText => {
  const [got, setGot] = useState<Pick<WholeText, 'state' | 'code'> & { text?: string }>({
    state: whole === undefined ? 'whole' : 'cut',
  });
  const load = async (id: string): Promise<void> => {
    setGot({ state: 'loading' });
    try {
      setGot({ state: 'whole', text: new TextDecoder().decode(await read(id)) });
    } catch (error) {
      setGot({ state: 'failed', code: error instanceof AskError ? error.code : 'unknown' });
    }
  };
  return {
    text: got.text ?? text,
    state: got.state,
    code: got.code,
    load: () => {
      if (whole !== undefined && got.state !== 'loading') void load(whole);
    },
  };
};
