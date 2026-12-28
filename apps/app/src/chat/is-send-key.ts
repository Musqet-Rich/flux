interface Key {
  key: string;
  shiftKey: boolean;
  // Enter then picks a word of the keyboard and ends no message.
  isComposing: boolean;
}

// Enter sends, and with Shift it starts a new line. On a touch screen it always does the latter, as
// its keyboard has no other key for that.
export const isSendKey = ({ key, shiftKey, isComposing }: Key, isTouch: boolean): boolean =>
  key === 'Enter' && !shiftKey && !isComposing && !isTouch;
