import { AskError } from './ask-error.ts';

// The bytes of one part of a file or a text, which come as base64url.
export const bytesOf = (text: string): Uint8Array<ArrayBuffer> => {
  try {
    return Uint8Array.from(
      atob(text.replaceAll('-', '+').replaceAll('_', '/')),
      (one) => one.codePointAt(0) ?? 0,
    );
  } catch {
    throw AskError.own('bad_answer', 'a part of a detail cannot be decoded');
  }
};
