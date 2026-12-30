type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'isComposing'>;

// Sends the way a normal send does not. Also on a touch screen, which can have a keyboard.
export const isOtherKey = ({ key, ctrlKey, metaKey, isComposing }: Key): boolean =>
  key === 'Enter' && (ctrlKey || metaKey) && !isComposing;
