import type { ReactElement } from 'react';

// Hands a text to another app, where the browser can do that. It goes without a title, which other
// apps show and keep.
export const ShareButton = ({ text }: { text: string }): ReactElement | null => {
  // Missing in some browsers, whatever the types say.
  if (!('share' in navigator)) return null;
  const share = async (): Promise<void> => {
    try {
      await navigator.share({ text });
    } catch {
      // The person thought better of it. The text is still there to copy.
    }
  };
  return (
    <button type="button" className="btn" onClick={() => void share()}>
      Share
    </button>
  );
};
