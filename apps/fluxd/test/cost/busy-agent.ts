import type { Agent, AgentStart, AgentTools } from '../../src/agent/agent.ts';
import type { Script, Step } from '../../src/agent/script.ts';
import { scriptedAgent } from '../../src/agent/scripted-agent.ts';
import { never } from '../running-agent.ts';

const words =
  'I looked at the files that this is about, changed what was needed and ran the tests. ';
const say = (text: string): Step => ({ do: 'say', text });
const read: Step = { do: 'tool', tool: 'Read', input: { path: 'a file' }, output: words };
const report = { kind: 'done', needs: 'none', status: words.repeat(3) };

// About as much as an agent writes in a turn.
const work: readonly Step[] = [say(words.repeat(2)), read, read, read, say(words.repeat(6))];

const asked = 'Do this: ';

// By its last message. One that begins with "Do this: " has the steps in it.
const does =
  (last: readonly Step[]): Script =>
  (messages) => {
    const line = messages.at(-1)?.text.split('\n').at(-1) ?? '';
    if (line.startsWith(asked)) return JSON.parse(line.slice(asked.length)) as Step[];
    if (line === 'Wait') return [say(words), { do: 'wait', until: never }];
    if (line === 'Write 2 MB') return [say(words.repeat(24_000))];
    return [...work, ...last];
  };

// The words that have it take these steps.
const wordsFor = (...steps: readonly Step[]): string => `${asked}${JSON.stringify(steps)}`;

// A call that is refused costs next to nothing, so it must not pass for one that was measured.
const strict = (tools: AgentTools): AgentTools => ({
  get list() {
    return tools.list;
  },
  call: async (name, ...given) => {
    const answer = await tools.call(name, ...given);
    if (answer.failed) throw new Error(`${name} was refused: ${answer.text}`);
    return answer;
  },
});

// An agent that works for about as long as one that costs nothing can: what is measured is fluxd. One that
// has a manager ends each turn with a report. It says of no session that its history is lost.
const make = (): Agent => {
  const plain = scriptedAgent(does([]));
  const managed = scriptedAgent(does([{ do: 'call', tool: 'flux_report', input: report }]));
  const known = new Set<string>();
  return {
    ...plain,
    history: () => Promise.resolve({ read: new Set<string>(), doubtful: false }),
    start: (start: AgentStart) => {
      const isManaged = start.tools?.list.some(({ name }) => name === 'flux_report') === true;
      const resume = start.resume === true && known.has(start.session);
      known.add(start.session);
      return (isManaged ? managed : plain).start({
        ...start,
        ...(start.tools && { tools: strict(start.tools) }),
        resume,
      });
    },
  };
};

export const busyAgent = { make, words: wordsFor, wait: 'Wait', large: 'Write 2 MB' };
