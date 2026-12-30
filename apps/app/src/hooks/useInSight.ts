import type { RefObject } from 'react';
import { useEffect, useEffectEvent, useRef } from 'react';

// Calls `seen` the first time this comes in sight.
export const useInSight = <E extends Element>(seen: () => void): RefObject<E | null> => {
  const element = useRef<E>(null);
  const report = useEffectEvent(seen);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      report();
    });
    if (element.current) observer.observe(element.current);
    return () => {
      observer.disconnect();
    };
  }, []);
  return element;
};
