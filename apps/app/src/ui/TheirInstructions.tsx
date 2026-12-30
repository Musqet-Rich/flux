import type { ReactElement } from 'react';

interface Props {
  // `null`: there is none any more.
  text: string | null;
  use: () => void;
}

// What someone else saved while this page had a text of its own. Letter for letter, without links.
export const TheirInstructions = ({ text, use }: Props): ReactElement => (
  <section className="theirs" aria-label="Saved somewhere else">
    <b>Saved somewhere else, and in force now</b>
    {text === null ? <p>No instructions.</p> : <pre dir="auto">{text}</pre>}
    <button type="button" className="btn" onClick={use}>
      Use this one
    </button>
  </section>
);
