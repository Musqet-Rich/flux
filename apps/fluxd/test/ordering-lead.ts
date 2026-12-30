import type { Agent } from '../src/agent/agent.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { BOX } from './box-log.ts';
import { byText } from './by-text.ts';
import { openingLead } from './opening-lead.ts';
import type { RunningBox } from './start-box.ts';
import { teamIn } from './team-world.ts';

const [web, api] = [`${BOX}-web`, `${BOX}-api`];
const order = 'Do this.\nAnd that.';

// At the message "go" it gives both of its Builders this order.
const agent = (): Agent =>
  scriptedAgent(
    byText({
      go: [{ do: 'call', tool: 'flux_send', input: { to: [web, api], message: order } }],
    }),
  );

// A Lead that begins with that, and its two Builders, that have had nothing yet.
const lead = (box: RunningBox): string => {
  const session = openingLead(box, 'go');
  const team = teamIn(box.store);
  for (const name of ['web', 'api']) {
    const body = { run: 'finished', doing: 'none' };
    box.store.append([{ kind: 'session.state', session: team.add(name, session), term: 1, body }]);
  }
  return session;
};

export const orderingLead = { web, api, order, agent, lead };
