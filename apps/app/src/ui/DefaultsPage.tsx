import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { AllModelDefaults } from './AllModelDefaults.tsx';
import { ChooseSetting } from './ChooseSetting.tsx';
import { MergedWorktrees } from './MergedWorktrees.tsx';
import { TeamLimit } from './TeamLimit.tsx';

const tokens = new Intl.NumberFormat('en-GB');

const daysText = (value: number | 'off' | 'forever'): string => {
  if (value === 'off') return 'Never';
  if (value === 'forever') return 'Forever';
  return value === 1 ? '1 day' : `${String(value)} days`;
};

const awayNames = {
  'ask-after-24h': 'Ask after 24 hours',
  'carry-on': 'Always carry on',
  ask: 'Always ask',
} as const;

const AfterAway = ({ parts }: { parts: AppParts }): ReactElement => (
  <ChooseSetting
    {...{ parts }}
    sort="away"
    label="After a long time away"
    offered={['ask-after-24h', 'carry-on', 'ask']}
    nameOf={(value) => awayNames[value]}
  >
    What a box does with work that was cut off and messages that waited, once it wakes or Flux
    starts there again. If it asks, a turn that still runs is ended first, the session needs you,
    and one tap lets it go on. Always ask: also after a short sleep or a crash. This applies the
    next time a box wakes or starts.
  </ChooseSetting>
);

const KeepDetails = ({ parts }: { parts: AppParts }): ReactElement => (
  <ChooseSetting
    {...{ parts }}
    sort="keep-details"
    label="Keep tool details"
    offered={[30, 90, 365, 'forever']}
    nameOf={daysText}
  >
    Counted from when a session settled. Each box deletes older ones for good, every six hours and
    each time Flux starts there. The chat itself stays.
  </ChooseSetting>
);

// How all sessions go, unless something else is said for one. Only what a box goes by.
export const DefaultsPage = ({ parts }: { parts: AppParts }): ReactElement => (
  <>
    <AllModelDefaults {...{ parts }} />
    <ChooseSetting
      {...{ parts }}
      sort="send"
      label="What a normal send does"
      offered={['steer', 'queue']}
      nameOf={(value) => (value === 'steer' ? 'Steer' : 'Queue')}
    >
      Steer: the agent gets the message as soon as it can, also in the middle of its work. Queue: it
      waits for its turn. While an agent works, the other way is a button above the message box.
      Holding Send down does the same, and so does Enter with Ctrl or Cmd. This applies at once, on
      every device. A message already sent stays as it was.
    </ChooseSetting>
    <ChooseSetting
      {...{ parts }}
      sort="compact-at"
      label="Compact at"
      offered={[67_000, 100_000, 150_000, 200_000, 300_000, 500_000, 967_000]}
      nameOf={(value) => `${tokens.format(value)} tokens`}
    >
      Applies from the next turn. An agent whose context has grown to this size sums up what it
      knows before it goes on. Lower costs less, higher forgets less. A session whose model has room
      for less does it sooner, 33,000 tokens before it is full. Its details say at which size.
    </ChooseSetting>
    <AfterAway {...{ parts }} />
    <ChooseSetting
      {...{ parts }}
      sort="settle-after"
      label="Settle quiet sessions after"
      offered={[1, 3, 7, 'off']}
      nameOf={daysText}
    >
      Applies at once. A session that needs you, that has something new for you or that still has
      work to do never settles by itself. Nor does the Director, or a session that reports to
      another. With Never, sessions stay in the list until you settle them.
    </ChooseSetting>
    <TeamLimit {...{ parts }} />
    <MergedWorktrees {...{ parts }} />
    <KeepDetails {...{ parts }} />
  </>
);
