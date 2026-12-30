import type { AgentTools } from '../agent/agent.ts';
import { team } from '../team/team.ts';
import type { ToolPlace } from './flux-tool.ts';
import { fluxTools } from './flux-tools.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { writeEntries } from './write-entries.ts';

const notNow = { text: 'Not now: your turn is being ended.', failed: true };

// The tools of Flux, for one process of the agent of a session. `mayAsk`: whether a turn runs that is
// to go on. What it writes would else count for nothing, or come as a surprise. `report`: see `ToolPlace`.
export const toolCalls = (
  parts: SessionParts,
  log: SessionLog,
  mayAsk: () => boolean,
  report: ToolPlace['report'] = () => false,
): AgentTools => ({
  list: fluxTools.list(parts.repos.files.shared.folder, team.roleNow(parts.log, log.session)),
  call: async (name, input, isSubagent = false) => {
    const turnNow = (): string | undefined => log.state()?.turn?.id;
    const turn = turnNow();
    // Also if another turn runs by now, as what was asked in one that was stopped is not wanted there.
    const isOver = (): boolean =>
      !mayAsk() || turnNow() !== turn || log.isDeleted() || !log.isCurrent();
    if (isOver()) return notNow;
    let isLate = false;
    // The tool may have waited for something.
    const mustGoOn = (): void => {
      isLate = isOver();
      if (isLate) throw new TypeError('the turn is over');
    };
    const place: ToolPlace = {
      box: parts.box,
      log,
      isSubagent,
      check: (wanted) => parts.repos.check(wanted),
      newId: () => parts.newId(),
      give: (path) =>
        parts.repos.files.give(log.state()?.folder ?? parts.reposFolder, path, () => !isOver()),
      write: (drafts) => {
        mustGoOn();
        writeEntries(parts, drafts);
      },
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
