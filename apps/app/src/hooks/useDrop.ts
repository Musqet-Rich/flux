import { useEffect, useEffectEvent, useState } from 'react';

import { holdsFiles } from '../files/holds-files.ts';

// Whoever has a window open over the page does not see what is under it.
const isCovered = (): boolean => document.querySelector('dialog[open]') !== null;

// Files that are dropped anywhere on the page, while nothing lies over it. Gives back whether some
// are held over it. What is not taken here is left to `useDropGuard`.
export const useDrop = (dropped: (files: readonly File[]) => void): boolean => {
  const [isOver, setIsOver] = useState(false);
  const drop = useEffectEvent(dropped);
  useEffect(() => {
    const over = (event: DragEvent): void => {
      if (!holdsFiles(event) || isCovered()) return;
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      setIsOver(true);
    };
    const left = (event: DragEvent): void => {
      if (event.relatedTarget === null) setIsOver(false);
    };
    const release = (event: DragEvent): void => {
      if (!holdsFiles(event)) return;
      setIsOver(false);
      if (!isCovered()) drop([...(event.dataTransfer?.files ?? [])]);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', left);
    window.addEventListener('drop', release);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', left);
      window.removeEventListener('drop', release);
    };
  }, []);
  return isOver;
};
