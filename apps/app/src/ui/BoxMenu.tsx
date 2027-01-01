import type { ReactElement } from 'react';

import type { BoxChoice } from '../new/box-choices.ts';
import type { NewSession } from '../new/new-session.ts';
import { ChoiceList } from './ChoiceList.tsx';
import type { Frame } from './NewMenu.tsx';
import { NewMenu } from './NewMenu.tsx';

interface Props {
  all: readonly BoxChoice[];
  meant: BoxChoice | undefined;
  fresh: Pick<NewSession, 'box'>;
  frame: Frame;
}

const nameOf = ({ name, isAwake }: BoxChoice): string => (isAwake ? name : `${name} (away)`);

// Which box a new session runs on. With only one there is nothing to choose.
export const BoxMenu = (props: Props): ReactElement | null => {
  const { all, meant, fresh, frame } = props;
  const { isStill } = frame;
  if (meant === undefined || all.length < 2) return null;
  const name = nameOf(meant);
  return (
    <NewMenu title="Box" says={name} shown={[name]} frame={frame}>
      {(done) => (
        <ChoiceList
          label="Box"
          value={meant.box}
          options={all.map((one) => ({
            value: one.box,
            name: nameOf(one),
            isOff: !one.isAwake && one.box !== meant.box,
          }))}
          pick={fresh.box.set}
          {...{ isStill, done }}
        />
      )}
    </NewMenu>
  );
};
