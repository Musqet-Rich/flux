// A little room, and two kinds of script letters that look alike here.
const harmless =
  /^(?:(?:chr|wbk)-[a-z-]+|tml-(?:(?:hat|tilde)-\d|vec|prime|(?:sml|med|lrg)-pad|display|jot|small|overline|underline|tag|tageqn|label|eqn)|mathcal|mathscr)$/u;
// These say again what the element has in its style or its `notation`.
const saidTwice: ReadonlySet<string> = new Set(['mrow tml-cancel', 'mrow upstrike']);

// The word of ours for a class that Temml gave an element, an empty one if it may be left out, or nothing if
// the formula could say something else without it.
export const ownClass = (type: string, name: string): string | undefined => {
  if (name === 'tml-left') return 'left';
  if (name === 'tml-right') return 'right';
  const isKnown = name === 'tml-fbox' || saidTwice.has(`${type} ${name}`) || harmless.test(name);
  return isKnown ? '' : undefined;
};
