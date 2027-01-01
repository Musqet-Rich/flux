import type { ReactElement, ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';

import { copiedText } from '../page/copied-text.ts';
import type { Copy } from '../page/copy-context.ts';
import { copyContext } from '../page/copy-context.ts';

// Long enough for two words.
const shownFor = 2000;
// As high as it is, in pixels and a little more.
const room = 40;

interface Said {
  text: string;
  left: number;
  top: number;
  isAbove: boolean;
}

const saidAt = (text: string, at: Element): Said => {
  // Code may go on in the next line. It is said where it begins.
  const { left, top, bottom } = at.getClientRects()[0] ?? at.getBoundingClientRect();
  const isAbove = top >= room;
  return { text, left, top: isAbove ? top : bottom, isAbove };
};

// It lies over everything, as a message draws nothing beside itself, and the screens of a phone are moved.
const show = (bubble: HTMLElement | null): void => {
  if (bubble !== null && 'showPopover' in bubble) bubble.showPopover();
};

// Gives back how to stop it.
const after = (wait: number, clear: (nothing?: undefined) => void): (() => void) => {
  const over = setTimeout(clear, wait);
  return () => {
    clearTimeout(over);
  };
};

// Says what came of copying something in `children`, for a moment and right at it, so that no text moves.
export const CopySaid = ({ children }: { children: ReactNode }): ReactElement => {
  const [said, setSaid] = useState<Said | undefined>();
  const copy = useCallback<Copy>(async (text, at) => {
    const isCopied = await copiedText(text);
    setSaid(saidAt(isCopied ? 'Copied' : 'Not copied', at));
  }, []);
  useEffect(() => (said === undefined ? undefined : after(shownFor, setSaid)), [said]);
  return (
    <copyContext.Provider value={copy}>
      {children}
      {/* Always there, or a screen reader would not hear of it. */}
      <output className="unseen">{said?.text}</output>
      {said === undefined ? null : (
        <span
          ref={show}
          className={said.isAbove ? 'copied above' : 'copied'}
          popover="manual"
          aria-hidden="true"
          style={{ left: `min(${String(said.left)}px, 100vw - 8em)`, top: said.top }}
        >
          {said.text}
        </span>
      )}
    </copyContext.Provider>
  );
};
