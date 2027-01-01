// An element of a formula as we draw it. Everything in it is from a list of ours, but for the texts.
export interface MathsNode {
  name: string;
  attributes: Readonly<Record<string, string>>;
  // Classes of ours, see `styles/maths.css`.
  words: readonly string[];
  children: readonly (MathsNode | string)[];
}
