const [to, from] = [new TextEncoder(), new TextDecoder()];

export const utf8 = {
  json: (value: object): Uint8Array<ArrayBuffer> =>
    new Uint8Array(to.encode(JSON.stringify(value))),
  text: (bytes: Uint8Array): string => from.decode(bytes),
};
