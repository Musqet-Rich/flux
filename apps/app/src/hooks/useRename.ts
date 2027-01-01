import type { SessionRow } from '@flux/protocol';
import { isBlank } from '@flux/protocol';
import { useEffect, useRef, useState } from 'react';

import type { Naming, NotNamed } from '../list/naming.ts';
import { titleText } from '../list/title-text.ts';
import { useWatched } from './useWatched.ts';

interface Options {
  // As it was when the operator asked to rename it.
  row: SessionRow;
  naming: Pick<Naming, 'rename' | 'rowNow'>;
  done: () => void;
}

interface RenameState {
  title: string;
  type: (title: string) => void;
  save: () => void;
  isSaving: boolean;
  // Why it does not have that name.
  why: string | undefined;
}

// What the window says after a try. `other`: what it is called now, if that is not what it was when they asked.
const sentence = ({ why, how }: NotNamed, other: string | undefined): string => {
  const now = other === undefined ? '' : ` It is called “${titleText(other)}” now.`;
  return `${why}${now}${how === 'refused' ? ' Save again to call it this.' : ''}`;
};

// A new name for a session, until its box has it. What was typed stays if somebody else was quicker.
export const useRename = ({ row, naming, done }: Options): RenameState => {
  const [title, setTitle] = useState(row.title);
  const [not, setNot] = useState<NotNamed>();
  // A box was asked before. From then on the window says what the session is called, and another try goes by
  // that.
  const [isAgain, setIsAgain] = useState(false);
  const latest = useWatched(naming.rowNow(row));
  const seen = isAgain ? latest : row;
  const [isSaving, setIsSaving] = useState(false);
  // Until the window is closed. By the time of an answer there may be another one.
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  const send = async (): Promise<void> => {
    setIsSaving(true);
    setNot(undefined);
    const came = await naming.rename(seen, title.trim());
    if (!isOpen.current) return;
    setIsSaving(false);
    if (came === null) {
      done();
      return;
    }
    if (came.how !== 'unsent') setIsAgain(true);
    setNot(came);
  };

  return {
    title,
    type: setTitle,
    save: () => {
      if (isSaving) return;
      if (isBlank(title)) setNot({ why: 'A session needs a name.', how: 'unsent' });
      else void send();
    },
    isSaving,
    why: not && sentence(not, seen.title === row.title ? undefined : seen.title),
  };
};
