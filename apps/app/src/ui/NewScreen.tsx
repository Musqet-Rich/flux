import type { ReactElement } from 'react';
import { useEffect, useId, useRef } from 'react';

import { useNew } from '../hooks/useNew.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { MessageBox } from './MessageBox.tsx';
import { NewPlace } from './NewPlace.tsx';
import { NewRuns } from './NewRuns.tsx';
import { ScreenBar } from './ScreenBar.tsx';
import { StartState } from './StartState.tsx';
import { WhoPays } from './WhoPays.tsx';

interface Props {
  parts: Pick<AppParts, 'attached' | 'connection' | 'fresh' | 'isTouch' | 'navigation'>;
  now: number;
}

// Where a session begins: what to do, on which box, and in which folder.
export const NewScreen = ({ parts, now }: Props): ReactElement => {
  const { fresh, navigation } = parts;
  const { starting, isStill, waitsFor, isUp, pays, model, start, ...place } = useNew(parts, now);
  const isTouch = useWatched(parts.isTouch);
  const { isChat } = useWatched(navigation);
  const about = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (isChat) field.current?.focus({ preventScroll: true });
  }, [isChat]);

  return (
    <>
      <ScreenBar back={navigation.back}>
        <h2 className="ttl ell">New session</h2>
      </ScreenBar>
      <div className="scroll">
        <section className="fresh" aria-label="New session">
          <h3>What needs doing?</h3>
          <MessageBox
            {...{ field, isStill, waitsFor, isTouch, about }}
            hint="What do you want done?"
            draft={fresh.draft}
            attach={{ parts, place: '', box: place.meant?.box, agent: model.tool.meant }}
            action="Start"
            send={() => {
              start();
              // It stays until there is a session that has it.
              return false;
            }}
          />
          <NewPlace {...{ fresh, isStill, ...place }} />
          {place.meant === undefined ? null : (
            <NewRuns {...{ model, isStill }} box={place.meant.name} />
          )}
          <WhoPays id={about} lines={pays} />
          <StartState
            {...{ starting, isUp }}
            all={place.all}
            director={model.team.director}
            withdraw={fresh.withdraw}
          />
        </section>
      </div>
    </>
  );
};
