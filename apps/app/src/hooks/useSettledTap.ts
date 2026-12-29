import { useLayoutEffect, useState } from 'react';

import { SettledTap } from '../page/settled-tap.ts';

interface Taps {
  // Does it if the tap was on what is in sight now.
  take: (act: () => void) => void;
  // For what the buttons are in.
  hears: {
    onPointerDownCapture: () => void;
    onPointerCancelCapture: () => void;
    onKeyDownCapture: () => void;
  };
}

// For buttons that answer something which can change under a finger. `shown`: all that they are
// about, in one text.
export const useSettledTap = (shown: string): Taps => {
  const [tap] = useState(() => new SettledTap());
  useLayoutEffect(() => {
    tap.appeared(shown);
  }, [tap, shown]);
  return {
    take: tap.take,
    hears: {
      onPointerDownCapture: tap.press,
      onPointerCancelCapture: tap.forget,
      onKeyDownCapture: tap.forget,
    },
  };
};
