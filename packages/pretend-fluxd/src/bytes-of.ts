export const bytesOf = (data: string): Uint8Array =>
  Uint8Array.from(
    atob(data.replaceAll('-', '+').replaceAll('_', '/')),
    (one) => one.codePointAt(0) ?? 0,
  );
