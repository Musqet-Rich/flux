type Key = Pick<
  KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'repeat'
>;

const isApple = (platform: string): boolean => /^(?:Mac|iP)/u.test(platform);

// Cmd K on a Mac and Ctrl K elsewhere. Ctrl K stays with the text field on a Mac, where it deletes the
// rest of the line.
const is = (event: Key, platform: string): boolean => {
  const { key, ctrlKey, metaKey, shiftKey, altKey, isComposing, repeat } = event;
  if (key.toLowerCase() !== 'k' || shiftKey || altKey || isComposing || repeat) return false;
  return isApple(platform) ? metaKey && !ctrlKey : ctrlKey && !metaKey;
};

// As it stands on the button.
const name = (platform: string): string => (isApple(platform) ? '⌘K' : 'Ctrl K');

export const searchKey: { is: typeof is; name: typeof name } = { is, name };
