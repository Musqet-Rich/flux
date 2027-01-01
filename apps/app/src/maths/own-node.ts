import type { TemmlNode } from 'temml/temml.js';

import type { MathsNode } from './maths-node.ts';
import { ownAttribute } from './own-attribute.ts';
import { ownClass } from './own-class.ts';
import { ownStyle } from './own-style.ts';

const names: ReadonlySet<string> = new Set(
  (
    'math mrow mi mn mo mtext mspace mstyle mpadded mphantom mfrac msqrt mroot msub msup msubsup ' +
    'munder mover munderover mmultiscripts mprescripts mtable mtr mtd menclose'
  ).split(' '),
);
const notations: ReadonlyMap<string, string> = new Map([
  ['updiagonalstrike', 'cancel'],
  ['box', 'boxed'],
]);

// `a:b;c:d`, and the same as an object.
const stylesOf = ({ type, attributes, style, children }: TemmlNode): [string, string][] => {
  // A cell that Temml adds to a short row has its own settings in the place of a style.
  const isAdded = type === 'mtd' && children?.length === 0 && 'level' in (style ?? {});
  const given = attributes?.['style'];
  const written = (typeof given === 'string' ? given : '')
    .split(';')
    .filter((one) => one !== '')
    .map((one): [string, unknown] => {
      const [name = '', ...value] = one.split(':');
      return [name.trim(), value.join(':')];
    });
  return [...written, ...Object.entries(isAdded ? {} : (style ?? {}))]
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([name, value]) => [
      name.replaceAll(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase()),
      String(value).replace(/;$/u, '').trim(),
    ]);
};

// The word for an attribute that is none of ours, as with `ownStyle`.
const wordFor = ({ type, classes }: TemmlNode, name: string, value: string): string | undefined => {
  switch (name) {
    // A rule has the colour of the text. Any other ground is a colour, and those are left out.
    case 'mathbackground':
      return type === 'mspace' ? 'rule' : '';
    case 'notation':
      return notations.get(value);
    case 'columnalign':
      return value === 'left' ? 'left' : undefined;
    case 'linebreak':
    case 'style':
      return '';
    case 'id':
      return classes?.includes('tml-label') === true ? '' : undefined;
    default:
      return undefined;
  }
};

// An element of Temml's as one of ours, still without what is in it. Nothing if there is anything about it
// that we neither draw nor know to be harmless.
export const ownNode = (node: TemmlNode): Omit<MathsNode, 'children'> | undefined => {
  const { type } = node;
  if (type === undefined || !names.has(type)) return undefined;
  const attributes: Record<string, string> = {};
  const words: (string | undefined)[] = [];
  for (const [name, value] of Object.entries(node.attributes ?? {})) {
    const own = ownAttribute(name, String(value));
    if (own === undefined) words.push(wordFor(node, name, String(value)));
    else attributes[name] = own;
  }
  words.push(
    ...stylesOf(node).map(([name, value]) => ownStyle(type, name, value)),
    ...(node.classes ?? [])
      .flatMap((some) => some.split(' '))
      .map((one) => (one === '' ? '' : ownClass(type, one))),
  );
  const known = words.filter((word) => word !== undefined);
  if (known.length < words.length) return undefined;
  return {
    // A browser that knows this one would draw lines of its own.
    name: type === 'menclose' ? 'mrow' : type,
    attributes,
    words: known.filter((word) => word !== ''),
  };
};
