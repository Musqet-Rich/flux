import type { CommandResult } from '@flux/protocol';

import type { AgentTools } from '../agent/agent.ts';
import { team } from '../team/team.ts';
import type { ToldInTurn, ToolPlace } from './flux-tool.ts';
import { fluxTools } from './flux-tools.ts';
import { giveOrders } from './give-orders.ts';
import { idOfCall } from './id-of-call.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { writeEntries } from './write-entries.ts';

const notNow = { text: 'Not now: your turn is being ended.', failed: true };

// What a tool sees of the box, and of the session, that is the same for every call.
const placeIn = (
  parts: SessionParts,
  log: SessionLog,
  isOver: () => boolean,
): Omit<ToolPlace, 'reportsRead' | 'isSubagent' | 'orders' | 'write' | 'report'> => ({
  box: parts.box,
  log,
  store: parts.log,
  details: parts.details,
  check: (wanted) => parts.repos.check(wanted),
  pullRequests: parts.pullRequests,
  newId: () => parts.newId(),
  give: (path) =>
    parts.repos.files.give(log.state()?.folder ?? parts.reposFolder, path, () => !isOver()),
  agents: [...parts.agents.keys()],
  silentOnRequests: [...parts.agents].flatMap(([name, here]) =>
    here?.agent.features.isSilentOnRequests === true ? [name] : [],
  ),
  repos: async () => (await parts.repos.list()).repos,
});

const cameToNothing = (result: CommandResult | undefined): boolean =>
  result?.state === 'refused' || result?.state === 'failed';

// Those of one call of a tool in this turn.
const ordersOf =
  (
    from: Parameters<typeof giveOrders>[0],
    turn: string | undefined,
    call: string,
    told: ToldInTurn,
  ): ToolPlace['orders'] =>
  async (orders, within) => {
    const came = await giveOrders(
      { ...from, ...(within !== undefined && { within }) },
      orders.map((one, at) => {
        const { to, name } = one;
        // One call may take back several orders to one session, and it may stop one before it closes it.
        const before = orders.slice(0, at).filter((other) => other.to === to).length;
        const which = before === 0 ? [name] : [name, String(before)];
        return { ...one, id: idOfCall(from.log.session, turn ?? '', call, to, ...which) };
      }),
    );
    // The answer of every tool says so, and what is still open then comes with a wake.
    for (const { id, result } of came) if (cameToNothing(result)) told.orders.add(id);
    return came;
  };

// The tools of Flux, for one process of the agent of a session. `mayAsk`: whether a turn runs that is
// to go on. What it writes would else count for nothing, or come as a surprise. `told`: of the turn that runs.
// `report`: see `ToolPlace`.
export const toolCalls = (
  parts: SessionParts,
  log: SessionLog,
  mayAsk: () => boolean,
  told: () => ToldInTurn,
  report: ToolPlace['report'] = () => false,
): AgentTools => ({
  get list() {
    return fluxTools.list(parts.repos.files.shared.folder, team.roleNow(parts.log, log.session));
  },
  call: async (name, input, isSubagent = false, id = parts.newId()) => {
    const turnNow = (): string | undefined => log.state()?.turn?.id;
    const turn = turnNow();
    // Also if another turn runs by now, as what was asked in one that was stopped is not wanted there.
    const isOver = (): boolean =>
      !mayAsk() || turnNow() !== turn || log.isDeleted() || !log.isCurrent();
    if (isOver()) return notNow;
    let isLate = false;
    const heard = told();
    // The tool may have waited for something.
    const mustGoOn = (): void => {
      isLate = isOver();
      if (isLate) throw new TypeError('the turn is over');
    };
    const write: ToolPlace['write'] = (drafts) => {
      mustGoOn();
      writeEntries(parts, drafts);
    };
    const place: ToolPlace = {
      ...placeIn(parts, log, isOver),
      reportsRead: heard.reports,
      isSubagent,
      orders: ordersOf({ store: parts.log, log, write }, turn, id, heard),
      write,
      report: (said) => {
        mustGoOn();
        return report(said);
      },
    };
    try {
      return await fluxTools.call(place, name, input);
    } catch (error) {
      if (isLate) return notNow;
      parts.trouble(error);
      return { text: 'Flux could not write this down, so nothing was done.', failed: true };
    }
  },
});
