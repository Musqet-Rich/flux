const starts = (bytes: Uint8Array, at: number, text: string): boolean =>
  Array.from(text).every((letter, index) => bytes[at + index] === letter.codePointAt(0));

// The type of a picture that is shown in the page, by what is in it. A name and a `mime` are only
// claims. Nothing else is ever shown as a picture, and so no SVG, which can hold a page.
export const pictureKind = (bytes: Uint8Array): string | undefined => {
  if (starts(bytes, 0, '\u0089PNG\r\n\u001A\n')) return 'image/png';
  if (starts(bytes, 0, '\u00FF\u00D8\u00FF')) return 'image/jpeg';
  if (starts(bytes, 0, 'GIF87a') || starts(bytes, 0, 'GIF89a')) return 'image/gif';
  if (starts(bytes, 0, 'RIFF') && starts(bytes, 8, 'WEBP')) return 'image/webp';
  return undefined;
};
