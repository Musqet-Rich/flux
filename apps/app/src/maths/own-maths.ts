import type { TemmlNode } from 'temml/temml.js';

import { emOf } from './em-of.ts';
import { hidesWords } from './hides-words.ts';
import type { MathsNode } from './maths-node.ts';
import { ownNode } from './own-node.ts';

// Cannot be seen, or turns the writing round.
const unseen = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
// Temml puts these in itself: "applied to", and which form of a sign is meant.
const itsOwn = /\u2061|\uFE00|\uFE0E/gu;

const deepest = 40;
const most = 10_000;
// Spaces back that stand side by side, added up, in em. Three `\!` strike a letter with a `/`, and two are
// usual between the signs of a double integral.
const farthestBack = -0.34;

// How far up or down something may be moved, all that it stands in added up, in em. `\TeX` needs 0.22. More
// puts it over the line above, or out of its own, where it is cut off.
const farthestUp = 0.3;
// Less room than this is none, in em.
const noRoom = 0.05;

type Own = Omit<MathsNode, 'children'>;

const upOf = ({ attributes }: Own): number => Math.abs(emOf(attributes['voffset'] ?? '0') ?? 0);

// Whether it takes less room than what is seen in it, which then lies over the words beside it or is cut off.
const isSqueezed = ({ name, attributes }: Own, { children = [] }: TemmlNode): boolean =>
  name === 'mpadded' &&
  children.some(({ type }) => type !== 'mphantom') &&
  ['width', 'height', 'depth'].some((side) => (emOf(attributes[side] ?? '1em') ?? 1) < noRoom);

const backOf = ({ style }: TemmlNode): number =>
  Math.min(0, emOf(String(style?.['marginLeft']).replace(/;$/u, '')) ?? 0);

// Something without a name of its own: it only holds others, or is the place for the number of a line.
const isHolder = ({ type, classes = [], children = [] }: TemmlNode): boolean =>
  type === undefined &&
  (classes.length === 0 || (classes.join(' ') === 'tml-eqn' && children.length === 0));

interface Step {
  node: TemmlNode;
  // Where it goes, from the last to the first.
  into: (MathsNode | string)[];
  depth: number;
  // How far what it stands in is moved.
  up: number;
}

// Temml's tree as one of ours, or nothing if it has anything that we do not know: then the formula is shown
// as it was written. It does not call itself, so it ends at our limits and not at those of the device.
export const ownMaths = (root: TemmlNode): MathsNode | undefined => {
  const top: (MathsNode | string)[] = [];
  const steps: Step[] = [{ node: root, into: top, depth: 1, up: 0 }];
  let things = 0;
  let back = 0;
  for (let step = steps.pop(); step !== undefined; step = steps.pop()) {
    const { node, into, depth } = step;
    things += 1;
    if (things > most || depth > deepest) return undefined;
    if (node.type === undefined && node.text !== undefined) {
      if (unseen.test(node.text.replaceAll(itsOwn, ''))) return undefined;
      back = 0;
      into.unshift(node.text);
      continue;
    }
    back += backOf(node);
    if (back < farthestBack) return undefined;
    let inside = into;
    let { up } = step;
    if (!isHolder(node)) {
      const own = ownNode(node);
      if (own === undefined || isSqueezed(own, node)) return undefined;
      up += upOf(own);
      if (up > farthestUp) return undefined;
      const children: (MathsNode | string)[] = [];
      into.unshift({ ...own, children });
      inside = children;
    }
    for (const child of node.children ?? []) {
      steps.push({ node: child, into: inside, depth: depth + 1, up });
    }
  }
  const [made] = top;
  return made === undefined || typeof made === 'string' || hidesWords(made) ? undefined : made;
};
