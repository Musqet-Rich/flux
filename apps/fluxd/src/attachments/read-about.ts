import { ids } from '@flux/protocol';

// What is kept of one attachment beside its bytes.
export interface About {
  readonly id: string;
  // In bytes, of the whole.
  readonly size: number;
  // The app it came from.
  readonly by: string;
  // The sessions whose agent was given it.
  readonly sessions: readonly string[];
}

const isAbout = (value: unknown): value is About =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  ids.isRandom(value.id) &&
  'size' in value &&
  Number.isSafeInteger(value.size) &&
  'by' in value &&
  typeof value.by === 'string' &&
  'sessions' in value &&
  Array.isArray(value.sessions) &&
  value.sessions.every((one) => ids.isSession(one));

// Nothing if it makes no sense.
export const readAbout = (text: string): About | undefined => {
  try {
    const value: unknown = JSON.parse(text);
    return isAbout(value) ? value : undefined;
  } catch {
    return undefined;
  }
};
