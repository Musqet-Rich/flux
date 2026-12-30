import type { ComponentType, ReactElement } from 'react';
import { useId } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { TabList } from './TabList.tsx';

export interface TabProps {
  parts: AppParts;
  found: FoundSession;
  // The session no longer has to stay where it was in the list.
  released: () => void;
  // Gives the focus to the title above the tabs, when what had it is gone.
  toTitle: () => void;
}

export interface PanelTab {
  id: string;
  name: string;
  Shows: ComponentType<TabProps>;
}

// The tabs of the panel, and what is in the one that is chosen, which is the first at the start.
export const DetailsTabs = ({
  tabs,
  ...props
}: TabProps & { tabs: readonly PanelTab[] }): ReactElement | null => {
  const { navigation, panel } = props.parts;
  const { tab } = useWatched(panel);
  const base = useId();
  const chosen = tabs.find(({ id }) => id === tab) ?? tabs[0];
  if (chosen === undefined) return null;
  const { id: now, Shows } = chosen;
  const idOf = (id: string): string => `${base}${id}`;
  const panelId = `${base}panel`;
  return (
    <>
      <TabList
        {...{ tabs, idOf, panelId }}
        chosen={now}
        choose={(id) => {
          panel.change({ tab: id });
          // Or Back would lead from a file that is not on the screen.
          navigation.closeFile();
        }}
      />
      <div
        key={now}
        className="scroll about"
        role="tabpanel"
        id={panelId}
        aria-labelledby={idOf(now)}
      >
        <Shows {...props} />
      </div>
    </>
  );
};
