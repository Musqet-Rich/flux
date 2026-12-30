import { useEffect, useRef, useState } from 'react';

import { AskError } from '../connection/ask-error.ts';

export interface WhyNot {
  code: string;
  // As the box put it.
  text: string;
}

interface Got<T> {
  isLoading: boolean;
  said?: T | undefined;
  // What it has become since, while somebody may be reading what it was.
  newer?: T | undefined;
  // Why there is no answer to the last question. What was said before still stands.
  why?: WhyNot | undefined;
}

export interface Reading<T> extends Got<T> {
  again: () => void;
  showNewer: () => void;
}

const whyOf = (error: unknown): WhyNot =>
  error instanceof AskError
    ? { code: error.code, text: error.message }
    : { code: 'unknown', text: '' };

const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

// What a box says of something that changes there without a word. It is asked at the start, whenever
// `when` is another, and when somebody presses for it. With `isHeld` an answer that was not pressed
// for does not take the place of another one: it is only said that there is one. `ask` has to stay
// the same function for as long as it is the same question.
export const useReading = <T>(
  ask: () => Promise<T>,
  { when, isHeld }: { when: string; isHeld: boolean },
): Reading<T> => {
  const [got, setGot] = useState<Got<T>>({ isLoading: true });
  const [presses, setPresses] = useState(0);
  const isPressed = useRef(false);
  useEffect(() => {
    let isWanted = true;
    const mayReplace = isPressed.current || !isHeld;
    isPressed.current = false;
    const load = async (): Promise<void> => {
      setGot((before) => ({ ...before, isLoading: true }));
      try {
        const said = await ask();
        if (!isWanted) return;
        setGot((before) => {
          if (before.said === undefined || mayReplace) return { isLoading: false, said };
          const isNews = !isSame(before.said, said);
          return { isLoading: false, said: before.said, ...(isNews && { newer: said }) };
        });
      } catch (error) {
        if (isWanted) setGot((before) => ({ ...before, isLoading: false, why: whyOf(error) }));
      }
    };
    void load();
    return () => {
      isWanted = false;
    };
  }, [ask, when, presses, isHeld]);
  return {
    ...got,
    again: () => {
      isPressed.current = true;
      setPresses((before) => before + 1);
    },
    showNewer: () => {
      setGot(({ newer, said }) => ({ isLoading: false, said: newer ?? said }));
    },
  };
};
