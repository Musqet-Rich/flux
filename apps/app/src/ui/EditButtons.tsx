import type { ReactElement } from 'react';

import { useRunOrStop } from '../hooks/useRunOrStop.ts';

interface Props {
  // Missing while there is nothing to save, or nothing to save it to.
  save: (() => void) | undefined;
  // Missing as long as it can be saved.
  putInBox: (() => void) | undefined;
  // Missing unless the change is on its way.
  callOff: (() => void) | undefined;
  // Missing while it is.
  drop: (() => void) | undefined;
}

const Button = ({ name, press }: { name: string; press: () => void }): ReactElement => (
  <button type="button" className="btn" onClick={press}>
    {name}
  </button>
);

// What can be done with a changed message.
export const EditButtons = ({ save, putInBox, callOff, drop }: Props): ReactElement => {
  // "Withdraw" comes where "Save" was, and the second press of a double click is not meant for it.
  const press = useRunOrStop(save !== undefined, {
    stop: () => save?.(),
    start: () => callOff?.(),
  });
  return (
    <>
      {save === undefined ? null : <Button name="Save" press={press} />}
      {putInBox === undefined ? null : <Button name="Put it in the message box" press={putInBox} />}
      {callOff === undefined ? null : <Button name="Withdraw" press={press} />}
      {drop === undefined ? null : (
        <Button name={putInBox === undefined ? 'Cancel' : 'Discard'} press={drop} />
      )}
    </>
  );
};
