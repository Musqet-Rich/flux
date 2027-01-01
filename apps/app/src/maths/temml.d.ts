// What we use of Temml's smaller entry, which brings no types. What it makes is from a text that anybody
// may have written, so its values are looked at before they are used.
declare module 'temml/temml.js' {
  export interface TemmlNode {
    // Without it this is a text, or something that only holds others.
    type?: string;
    text?: string;
    attributes?: Readonly<Record<string, unknown>>;
    classes?: readonly string[];
    style?: Readonly<Record<string, unknown>>;
    children?: readonly TemmlNode[];
  }

  interface Temml {
    __renderToMathMLTree: (
      tex: string,
      options: {
        displayMode: boolean;
        throwOnError: boolean;
        trust: boolean;
        maxSize: [number, number];
      },
    ) => TemmlNode;
  }

  const temml: Temml;
  export default temml;
}
