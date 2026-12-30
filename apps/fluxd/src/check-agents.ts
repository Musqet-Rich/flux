import type { AgentCheck } from './agent/agent.ts';
import type { AgentHere } from './session/session-parts.ts';

export interface CheckAgentsOptions {
  // By name.
  agents: ReadonlyMap<string, AgentHere | undefined>;
  env: Readonly<Record<string, string>>;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
}

// An agent may update itself while fluxd runs.
const pause = 6 * 60 * 60_000;
// One that cannot be used is told as such to whoever opens a session, so that has to go soon after it was
// put right, also if no session asks for it.
const soon = 5 * 60_000;

const sentenceOf = (name: string, check: AgentCheck): string | undefined => {
  if (!check.usable) {
    const where = check.where === undefined ? '' : ` It is ${check.where}.`;
    return `${check.reason}${where} Until that is put right, no turn starts with ${name}.`;
  }
  return check.tested
    ? undefined
    : `this fluxd was not tested with ${name} ${check.version}. If a session goes wrong, that may be why.`;
};

// Tries each agent of this box at the start and now and then after it, and says what is wrong with
// it, once. Nothing waits for that. Gives what ends it, and resolves when no try runs any more.
export const checkAgents = ({ agents, env, warn }: CheckAgentsOptions): (() => Promise<void>) => {
  const said = new Map<string, string | undefined>();
  const bad = new Set<string>();
  let isOver = false;
  const checkOne = async (name: string, here: AgentHere): Promise<void> => {
    const check = await here.agent.check(env);
    // One that was given up says nothing of the agent.
    if (isOver) return;
    if (check.usable) bad.delete(name);
    else bad.add(name);
    const sentence = sentenceOf(name, check);
    if (sentence !== undefined && sentence !== said.get(name)) warn(sentence);
    said.set(name, sentence);
  };
  let checking: Promise<unknown> | undefined;
  const checkThose = async (isDue: (name: string) => boolean): Promise<void> => {
    // One that takes this long is not started twice.
    if (checking) return;
    const all = [...agents].flatMap(([name, here]) =>
      here && isDue(name) ? [checkOne(name, here)] : [],
    );
    checking = Promise.allSettled(all);
    await checking;
    checking = undefined;
  };
  void checkThose(() => true);
  const clocks = [
    setInterval(() => void checkThose(() => true), pause),
    setInterval(() => void checkThose((name) => bad.has(name)), soon),
  ];
  return async () => {
    isOver = true;
    for (const clock of clocks) clearInterval(clock);
    await checking;
  };
};
