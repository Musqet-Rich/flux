import type { ReactElement } from 'react';

const parts: readonly [string, string][] = [
  [
    'Who does what',
    'A session can be the Director. It takes your orders and hands the work to Leads, which it opens itself. A Lead looks after one piece of work, and the Builders that it opens do it. Each reports to the one above it, its manager, and you can write to any of them yourself. An ordinary session is in no team and works only for you.',
  ],
  [
    'The Director',
    'There is one at most. Choose “Nobody, as the Director” under “Reports to” when you start a session, or “Make it the Director” in the details of one that is there. The former Director becomes an ordinary session, and its Leads report to the new one. In the details of the Director you can also choose to have none: then the Leads work on, and what they report waits.',
  ],
  [
    'Stop',
    'Stop ends the turn that runs. Flux does not start a session again that you stopped, and its manager is told to leave it until you ask for it. An order from its manager still works, and so does a message from you. Where nothing runs there is nothing to stop.',
  ],
  [
    'When your phone rings',
    'A Lead or a Builder that needs something does not ring: its manager is told. Your phone rings if the Director needs you or has something to tell you at once, if the Director gets nothing for 30 minutes though somebody waits for it, or if a Lead or a Builder needs somebody and has no manager. Without a Director the same 30 minutes count for each Lead. For a manager that you stopped yourself it stays quiet. Which rings you get, and when, is chosen in the settings under “Notifications”.',
  ],
  [
    'Reports in the chat',
    'Each turn of a Lead or a Builder ends with a report. Flux gives its manager what needs an answer soon, and collects what only informs. In the manager’s chat that is one row, which begins with “Flux:”. Open it to read the reports.',
  ],
  [
    'Settling a Lead',
    'A Lead is not settled or deleted while a Builder of it is open. Flux shows what becomes of each and settles or deletes them together, and one undo brings all of them back.',
  ],
];

// How a team works, for whoever has none yet or wonders why the phone was quiet.
export const HelpTeam = (): ReactElement => (
  <>
    <h4>A team</h4>
    <dl className="guide">
      {parts.map(([name, text]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  </>
);
