import { useEffect, useRef } from 'react';

interface Ways {
  start: () => void;
  stop: () => void;
}

// Longer than it takes to see that a button has changed under a finger on its way to it.
const moment = 700;

// The press of a button that starts something, and stops it while it goes on. Whoever meant to stop
// what ended just then does not start the next thing.
export const useRunOrStop = (isBusy: boolean, { start, stop }: Ways): (() => void) => {
  const wasBusy = useRef(false);
  const since = useRef(-Infinity);
  useEffect(() => {
    if (wasBusy.current && !isBusy) since.current = Date.now();
    wasBusy.current = isBusy;
  }, [isBusy]);
  return () => {
    if (isBusy) stop();
    else if (Date.now() - since.current >= moment) start();
  };
};
