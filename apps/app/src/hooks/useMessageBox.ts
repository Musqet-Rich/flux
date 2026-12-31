import { useId } from 'react';

import type { SendWays } from '../chat/send-ways.ts';
import type { Watchable } from '../connection/watched.ts';
import { useDrop } from './useDrop.ts';
import type { FilesFor, MessageFiles } from './useFiles.ts';
import { useFiles } from './useFiles.ts';
import type { HeldButton } from './useHeldPress.ts';
import { useHeldPress } from './useHeldPress.ts';
import { useWatched } from './useWatched.ts';

export interface WrittenParts {
  draft: Watchable<string>;
  // Where its files are kept, and the box they go to.
  attach: FilesFor;
  // What is written is on its way and cannot be changed.
  isStill: boolean;
  // It can be written, but not sent yet.
  isWaiting: boolean;
  // Whether there was anything to send. `isOther`: the other way.
  send: (text: string, isOther: boolean) => boolean;
  ways: SendWays | undefined;
  // The operator goes on writing.
  toField: () => void;
}

export interface Written extends HeldButton {
  text: string;
  files: MessageFiles;
  add: (files: readonly File[]) => void;
  // Files are held over the page.
  isOver: boolean;
  // Whether it cannot go now.
  isOff: boolean;
  submit: () => void;
  // Missing if both ways come to the same.
  submitOther: (() => void) | undefined;
  // The id of what is said of the ways.
  says: string;
}

// What is written in a message box with its files, and what sends it.
export const useMessageBox = (parts: WrittenParts): Written => {
  const { draft, attach, isStill, isWaiting, send, ways, toField } = parts;
  const says = useId();
  const text = useWatched(draft);
  const files = useFiles(attach);
  const add = (more: readonly File[]): void => {
    if (!isStill) files.add(more);
  };
  const isOff = isStill || isWaiting || !files.isReady;
  const go = (isOther: boolean): void => {
    if (isOff) return;
    if (send(text, isOther)) draft.set('');
    toField();
  };
  const other = (): void => {
    go(true);
  };
  const hasOther = ways?.choice !== undefined && !isStill;
  const isEmpty = text.trim() === '' && files.all.length === 0;
  return {
    ...useHeldPress(hasOther && !isEmpty && !isOff ? other : undefined),
    text,
    files,
    add,
    isOver: useDrop(add),
    isOff,
    submit: () => {
      go(false);
    },
    submitOther: hasOther ? other : undefined,
    says,
  };
};
