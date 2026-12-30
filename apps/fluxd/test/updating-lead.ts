import type { Agent } from '../src/agent/agent.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { BOX } from './box-log.ts';
import { byText } from './by-text.ts';
import { openingLead } from './opening-lead.ts';
import type { RunningBox } from './start-box.ts';
import { teamIn } from './team-world.ts';

const web = `${BOX}-web`;

// At the message "go" it closes its Builder and names it.
const agent = (): Agent =>
  scriptedAgent(
    byText({
      go: [
        { do: 'call', tool: 'flux_update', input: { session: web, title: 'Done', close: true } },
      ],
    }),
  );

// A Lead that begins with that, and its Builder, that has had nothing yet. Gives back the Lead.
const lead = (box: RunningBox): string => {
  const session = openingLead(box, 'go');
  const body = { run: 'finished', doing: 'none' };
  const builder = teamIn(box.store).add('web', session);
  box.store.append([{ kind: 'session.state', session: builder, term: 1, body }]);
  return session;
};

export const updatingLead = { web, agent, lead };
