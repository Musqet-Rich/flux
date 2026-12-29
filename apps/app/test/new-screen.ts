// The page at the screen for a new session, on boxes played by hand. Not a test itself.
import type { OpenPage } from './OpenPage.tsx';
import { openPage } from './OpenPage.tsx';
import { box as home, result } from './hand-line.ts';
import { idOf, madeRow } from './made-row.ts';
import { madeValue } from './made-value.ts';

export const second = 'box-box-box-box-box-02';
export const goodAccount = { id: 'plan', name: 'Work plan', type: 'subscription' };
export const paidAccount = { id: 'key', name: 'Team key', type: 'api' };

export interface NewPage extends OpenPage {
  type: (label: string, text: string) => void;
  field: (label: string) => HTMLInputElement;
  // What the box is asked to begin.
  opens: () => { id: string; to: string; args: unknown }[];
  // The entries of a box that is awake, by kind and body.
  says: (...all: [string, object][]) => void;
  ends: (id: string, state: string, code?: string | null) => void;
  // The session has begun, and is in the list.
  begins: (id: string, name: string) => void;
}

const setValue = (field: HTMLElement, text: string): void => {
  const { prototype } = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

const opensOf = ({ seam }: OpenPage): ReturnType<NewPage['opens']> =>
  seam.lines
    .flatMap((line) => line.asked('command.send'))
    .map(({ params }) => params as { id: string; to: string; name: string; args: unknown })
    .filter(({ name }) => name === 'session.open');

export const newScreen = (options: Parameters<typeof openPage>[1] = {}): NewPage => {
  const page = openPage([], options);
  let seq = 100;
  const field = (label: string): HTMLInputElement => {
    const found =
      page.page.querySelector<HTMLInputElement>(`main [aria-label="${label}"]:not(section)`) ??
      [...page.page.querySelectorAll('main label')]
        .find((one) => one.textContent.startsWith(label))
        ?.querySelector<HTMLInputElement>('input, select');
    if (!found) throw new Error(`there is no field ${label}`);
    return found;
  };
  const hears = (body: object, name?: string): void => {
    seq += 1;
    page.box(() => {
      page.seam.line.entries(result(seq, body));
      if (name !== undefined) page.seam.line.live('session', madeRow(name));
    });
  };
  const one: NewPage = {
    ...page,
    field,
    type: (label, text) => {
      page.box(() => {
        setValue(field(label), text);
      });
    },
    opens: () => opensOf(page),
    says: (...all) => {
      page.box(() => {
        for (const [kind, body] of all) {
          seq += 1;
          page.seam.line.entries(madeValue(seq, kind, body));
        }
      });
    },
    ends: (id, state, code = null) => {
      hears({ id, state, code });
    },
    begins: (id, name) => {
      hears({ id, state: 'done', code: null, answer: { session: idOf(name) } }, name);
    },
  };
  page.box(() => {
    page.seam.line.live('boxes', { box: home, awake: true });
  });
  return one;
};
