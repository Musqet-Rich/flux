// Those that people and agents write by name. Another one is shown as it was written.
const named: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', '\u00A0'],
  ['ensp', '\u2002'],
  ['emsp', '\u2003'],
  ['thinsp', '\u2009'],
  ['ndash', '–'],
  ['mdash', '—'],
  ['hellip', '…'],
  ['lsquo', '‘'],
  ['rsquo', '’'],
  ['ldquo', '“'],
  ['rdquo', '”'],
  ['laquo', '«'],
  ['raquo', '»'],
  ['bull', '•'],
  ['middot', '·'],
  ['larr', '←'],
  ['uarr', '↑'],
  ['rarr', '→'],
  ['darr', '↓'],
  ['harr', '↔'],
  ['times', '×'],
  ['divide', '÷'],
  ['minus', '−'],
  ['plusmn', '±'],
  ['ne', '≠'],
  ['le', '≤'],
  ['ge', '≥'],
  ['asymp', '≈'],
  ['infin', '∞'],
  ['deg', '°'],
  ['micro', 'µ'],
  ['frac12', '½'],
  ['sect', '§'],
  ['para', '¶'],
  ['copy', '©'],
  ['reg', '®'],
  ['trade', '™'],
  ['pound', '£'],
  ['euro', '€'],
  ['yen', '¥'],
  ['cent', '¢'],
  ['check', '✓'],
  ['cross', '✗'],
  ['lbrace', '{'],
  ['rbrace', '}'],
  ['lbrack', '['],
  ['rbrack', ']'],
  ['vert', '|'],
  ['ast', '*'],
  ['lowbar', '_'],
  ['grave', '`'],
  ['bsol', '\\'],
]);

const entity = /&(?:#(?<ten>\d{1,7})|#x(?<hex>[\da-f]{1,6})|(?<name>[a-z][a-z\d]{1,9}));/giu;

const ofCode = (code: number): string =>
  code === 0 || code > 0x10_ff_ff || (code >= 0xd8_00 && code <= 0xdf_ff)
    ? '\uFFFD'
    : String.fromCodePoint(code);

// `&lt;` is `<` in Markdown. What comes out is text like any other, and never read again.
export const decodeEntities = (text: string): string =>
  text.replaceAll(entity, (written, ten?: string, hex?: string, name?: string) => {
    if (ten !== undefined) return ofCode(Number(ten));
    if (hex !== undefined) return ofCode(Number(`0x${hex}`));
    return named.get(name ?? '') ?? written;
  });
