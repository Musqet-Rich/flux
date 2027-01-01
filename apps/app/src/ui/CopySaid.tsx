import type { ReactElement, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { copiedText } from '../page/copied-text.ts';
import type { Copy } from '../page/copy-context.ts';
import { copyContext } from '../page/copy-context.ts';

// Long enough for two words.
const shownFor = 2000;
// As high as it is, in pixels and a little more.
const room = 40;

interface Place {
  left: number;
  top: number;
  isAbove: boolean;
}
interface Said {
  text: string;
  // Which copy it is about.
  count: number;
  place: Place | undefined;
}

const placeOf = (at: Element): Place | undefined => {
  // It may have gone while the text was loaded.
  if (!at.isConnected) return undefined;
  // Code may go on in the next line. It is said where it begins.
  const { left, top, bottom } = at.getClientRects()[0] ?? at.getBoundingClientRect();
  const isAbove = top >= room;
  return { left, top: isAbove ? top : bottom, isAbove };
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
  const last = useRef(0);
  const place = said?.place;
  const copy = useCallback<Copy>(async (text, at) => {
    last.current += 1;
    const count = last.current;
    // One that is loaded slowly may be overtaken, and then the newer one counts.
    const isLast = (): boolean => count === last.current;
    const isCopied = await copiedText(text, isLast);
    if (isLast()) setSaid({ text: isCopied ? 'Copied' : 'Not copied', count, place: placeOf(at) });
  }, []);
  useEffect(
    () => () => {
      last.current += 1;
    },
    [],
  );
  useEffect(() => (said === undefined ? undefined : after(shownFor, setSaid)), [said]);
  return (
    <copyContext.Provider value={copy}>
      {children}
      {/* Always there, or a screen reader would not hear of it. */}
      <output className="unseen">
        {/* New each time, or the same word would be said only once. */}
        {said === undefined ? null : <span key={said.count}>{said.text}</span>}
      </output>
      {said === undefined || place === undefined ? null : (
        <span
          ref={show}
          className={place.isAbove ? 'copied above' : 'copied'}
          popover="manual"
          aria-hidden="true"
          style={{ left: `min(${String(place.left)}px, 100vw - 8em)`, top: place.top }}
        >
          {said.text}
        </span>
      )}
    </copyContext.Provider>
  );
};
