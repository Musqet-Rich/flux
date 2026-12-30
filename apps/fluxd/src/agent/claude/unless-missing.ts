import { SettingsUnreadableError } from '../settings-unreadable-error.ts';
import { isMissing } from '../is-missing.ts';

// What a look at a place found, or undefined when there is nothing. Only a missing place is
// nothing. For any other failure a key that is set there could pass unseen.
export const unlessMissing = async <T>(path: string, look: Promise<T>): Promise<T | undefined> => {
  try {
    return await look;
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw new SettingsUnreadableError(path);
  }
};
