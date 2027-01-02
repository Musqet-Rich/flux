import { useCallback, useContext, useEffect, useState } from 'react';

import { AskError } from '../connection/ask-error.ts';
import type { ToolPart } from '../details/split-tool-text.ts';
import { splitToolText } from '../details/split-tool-text.ts';
import type { ReadPart, SoFar } from '../files/file-so-far.ts';
import { fileSoFar } from '../files/file-so-far.ts';
import type { AppParts } from '../page/app-parts.ts';
import { openStepsContext } from '../page/open-steps-context.ts';
import type { OpenedFile } from './useOpenedFile.ts';
import { useOpenedFile } from './useOpenedFile.ts';
import { useWhileShown } from './useWhileShown.ts';

export interface ToolPlace {
  // The one that ran it.
  box: string;
  // An id names a tool only together with its turn.
  turn: string;
  id: string;
}

export interface ToolText extends Omit<OpenedFile, 'whole'> {
  // All of one of its parts, which may have to be loaded for that. What is shown stays as it is. Fails if it
  // is another text by now, as nobody has seen that one.
  all: (part: ToolPart) => string | (() => Promise<string>);
}

const changed = (): AskError => AskError.own('bad_answer', 'this is another text by now');

const rest = async (read: ReadPart, file: SoFar): Promise<SoFar> => {
  if (file.has === file.size) return file;
  const next = await fileSoFar.more(read, file);
  if (next === undefined) throw changed();
  return rest(read, next);
};

// What a tool did, as far as somebody has read it. Gone once that is closed.
export const useToolText = (
  { connection }: Pick<AppParts, 'connection'>,
  { box, turn, id }: ToolPlace,
): ToolText => {
  const steps = useContext(openStepsContext);
  const place = `${turn} ${id}`;
  const [handed] = useState(() => steps?.text(place));
  const whileShown = useWhileShown();
  const read = useCallback<ReadPart>(
    async (from) => {
      const asked = { sort: 'text', id, from, turn } as const;
      const piece = await connection.ask('detail.get', asked, box, whileShown());
      // The end of a tool may come late, and then there is more of it.
      return { ...piece, version: String(piece.given) };
    },
    [connection, box, turn, id, whileShown],
  );
  const { whole: _whole, ...reading } = useOpenedFile(read, '', handed);
  const { said } = reading;
  useEffect(() => said && steps?.showText(place, said), [steps, place, said]);
  return {
    ...reading,
    all: ({ of, text }) => {
      if (said === undefined || said.has === said.size) return text;
      return async () => {
        const part = splitToolText(await rest(read, said)).find((one) => one.of === of);
        if (part === undefined) throw changed();
        return part.text;
      };
    },
  };
};
