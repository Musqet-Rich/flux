import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { Pairing } from '../pair/pairing.ts';
import { Digits } from './Digits.tsx';
import { FirstScreen } from './FirstScreen.tsx';
import { LosesKey } from './LosesKey.tsx';
import { PairAnew } from './PairAnew.tsx';
import { PairingEnded } from './PairingEnded.tsx';

interface Props {
  pairing: Pairing;
  // This browser is paired already.
  isMember: boolean;
  back: () => void;
  // Another link, put in the field for it.
  take: (text: string) => boolean;
}

export const PairingScreen = ({ pairing, isMember, back, take }: Props): ReactElement => {
  const state = useWatched(pairing);
  // Another tab may have been paired since the page was opened. Then it is asked as well.
  const goBack =
    isMember || state.is === 'asking' ? (
      <button type="button" className="btn" onClick={back}>
        Leave it as it was
      </button>
    ) : undefined;
  switch (state.is) {
    case 'asking':
      return <PairAnew start={pairing.start} goBack={goBack} />;
    case 'connecting':
    case 'joined':
      return <FirstScreen title="Connecting to your computer" />;
    case 'digits':
      return (
        <FirstScreen title="Compare these six digits">
          <Digits digits={state.digits} />
          <p>
            Your computer shows six digits too. If they are the same, say yes there. If not, say no:
            somebody else may have the link.
          </p>
          <p className="muted">Waiting for your computer. Keep this page open.</p>
        </FirstScreen>
      );
    case 'ended':
      return <PairingEnded why={state.why} {...{ take, goBack }} />;
    case 'cannot':
      return state.error.code === 'loses_key' ? (
        <LosesKey actions={goBack} />
      ) : (
        <FirstScreen title="Not paired" actions={goBack}>
          <p>{state.error.message}</p>
        </FirstScreen>
      );
    default:
      return state satisfies never;
  }
};
