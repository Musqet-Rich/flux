import type { ReactElement } from 'react';

interface Props {
  // Missing while there is nothing to save, or nothing to save it to.
  save: (() => void) | undefined;
  // Missing as long as it can be saved.
  putInBox: (() => void) | undefined;
  // Missing while the change is on its way.
  drop: (() => void) | undefined;
}

const Button = ({ name, press }: { name: string; press: () => void }): ReactElement => (
  <button type="button" className="btn" onClick={press}>
    {name}
  </button>
);

// What can be done with a changed message.
export const EditButtons = ({ save, putInBox, drop }: Props): ReactElement => (
  <>
    {save === undefined ? null : <Button name="Save" press={save} />}
    {putInBox === undefined ? null : <Button name="Put it in the message box" press={putInBox} />}
    {drop === undefined ? null : (
      <Button name={putInBox === undefined ? 'Cancel' : 'Discard'} press={drop} />
    )}
  </>
);
