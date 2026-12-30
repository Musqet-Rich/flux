import { useEffect } from 'react';

// Tells `typed` of all that is written anywhere on the page, for as long as `isOn`.
export const useTyping = (isOn: boolean, typed: () => void): void => {
  useEffect(() => {
    const end = new AbortController();
    if (isOn) document.addEventListener('input', typed, { signal: end.signal });
    return () => {
      end.abort();
    };
  }, [isOn, typed]);
};
