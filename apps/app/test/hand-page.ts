// The address and the history of a page. Not a test itself.
export interface HandPage {
  location: { href: string; hash: string; pathname: string };
  history: { length: number; replaceState: History['replaceState'] };
  addEventListener: (type: 'hashchange', heard: () => void) => void;
  // As if somebody opened this address in the page that is there.
  goTo: (href: string) => void;
}

export const handPage = (href: string): HandPage => {
  const steps = [new URL(href)];
  const listeners: (() => void)[] = [];
  const at = (): URL => steps.at(-1) ?? new URL(href);
  return {
    location: {
      get href() {
        return at().href;
      },
      get hash() {
        return at().hash;
      },
      get pathname() {
        return at().pathname;
      },
    },
    history: {
      get length() {
        return steps.length;
      },
      replaceState: (_state, _unused, to) => {
        steps.splice(-1, 1, new URL(String(to), at()));
      },
    },
    addEventListener: (_, heard) => {
      listeners.push(heard);
    },
    goTo: (next) => {
      steps.push(new URL(next));
      for (const heard of listeners) heard();
    },
  };
};
