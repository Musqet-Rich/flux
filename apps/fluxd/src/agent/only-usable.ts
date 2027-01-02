import type { Agent, AgentCheck, SignInPlace } from './agent.ts';
import { AgentUnusableError } from './agent-unusable-error.ts';

// The same agent, but no turn starts with one that does not do what Flux needs, as who pays rests
// on that too (2-messages-versions, 3.4). One that was found bad is checked again at each look, so
// it goes on by itself once it is put right.
// `which`: names the program as it is now, so that one that was updated or is gone is checked anew.
export const onlyUsable = (agent: Agent, which: () => string = () => ''): Agent => {
  let checked = '';
  let running: Promise<AgentCheck> | undefined;
  let isUsable = false;
  // One at a time, whoever asks: it can take half a minute, and many sessions may wait for it.
  const check: Agent['check'] = async (env) => {
    if (!running) {
      isUsable = false;
      checked = which();
      running = agent.check(env);
    }
    const mine = running;
    try {
      const found = await mine;
      isUsable = found.usable;
      return found;
    } finally {
      if (running === mine) running = undefined;
    }
  };
  const onceUsable = async <T>(place: SignInPlace, act: () => Promise<T>): Promise<T> => {
    if (!running && isUsable && checked === which()) return act();
    const found = await check(place.env);
    if (!found.usable) throw new AgentUnusableError(found.reason);
    // It may have been updated while it was checked.
    return onceUsable(place, act);
  };
  const { logIn } = agent;
  return {
    ...agent,
    check,
    signIn: (place) => onceUsable(place, () => agent.signIn(place)),
    ...(logIn && { logIn: (place) => onceUsable(place, () => logIn(place)) }),
  };
};
