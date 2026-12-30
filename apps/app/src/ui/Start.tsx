import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppStart } from '../start/app-start.ts';
import { App } from './App.tsx';
import { FirstScreen } from './FirstScreen.tsx';
import { LinkField } from './LinkField.tsx';
import { LosesKey } from './LosesKey.tsx';
import { NewLink } from './NewLink.tsx';
import { PairingScreen } from './PairingScreen.tsx';

// The app, or what stands in its place until this browser is paired.
export const Start = ({ start }: { start: AppStart }): ReactElement | null => {
  const state = useWatched(start);
  switch (state.is) {
    case 'opening':
      return null;
    case 'no_key':
      return (
        <FirstScreen
          title="Pair this browser with your computer"
          actions={<LinkField take={start.take} />}
        >
          <NewLink />
          <p className="muted">
            Was it paired before? Then the browser has cleared what Flux kept in it. Pair it again.
          </p>
        </FirstScreen>
      );
    case 'cannot':
      return state.error.code === 'loses_key' ? (
        <LosesKey />
      ) : (
        <FirstScreen
          title="Flux cannot start here"
          actions={state.error.code === 'damaged' && <LinkField take={start.take} />}
        >
          <p>{state.error.message}</p>
          {state.error.code === 'damaged' && <NewLink />}
        </FirstScreen>
      );
    case 'pairing':
      return <PairingScreen {...state} back={start.back} take={start.take} />;
    case 'ready':
      return <App parts={state.parts} />;
    default:
      return state satisfies never;
  }
};
