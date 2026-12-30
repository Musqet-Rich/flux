import { useEffect } from 'react';

import { holdsFiles } from '../files/holds-files.ts';

const guard = (event: DragEvent): void => {
  if (!holdsFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
};

// Keeps the browser from opening a file that is dropped on the page: it would do so in its place, and
// the page would be gone. It comes before all else that listens, so what takes files can say so after.
export const useDropGuard = (): void => {
  useEffect(() => {
    window.addEventListener('dragover', guard, true);
    window.addEventListener('drop', guard, true);
    return () => {
      window.removeEventListener('dragover', guard, true);
      window.removeEventListener('drop', guard, true);
    };
  }, []);
};
