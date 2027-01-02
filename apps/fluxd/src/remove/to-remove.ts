import type { InstalledProgram } from '../service/installed-program.ts';
import type { ServiceManager } from '../service/service-manager.ts';
import type { EndedAgents } from './end-agents.ts';

// What `fluxd remove` has to do with.
export interface ToRemove {
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  readonly uid: number | undefined;
  // The fluxd that this was typed for. Nothing if it is a build from a checkout.
  // Looked at anew each time, as an update may come between.
  readonly program: () => InstalledProgram | undefined;
  // Nothing where a system has none.
  readonly launchd: ServiceManager | undefined;
  readonly print: (text: string) => void;
  // Whether the data goes too.
  readonly isWithData: boolean;
  // Whether the person says yes. Nothing if there is nobody to ask.
  readonly ask: ((question: string) => Promise<boolean>) | undefined;
  // The same for what cannot be undone: only the whole word is a yes, and it is asked once.
  readonly askForGood: ((question: string) => Promise<boolean>) | undefined;
  // The sessions at work in the fluxd that runs on this folder, a line for each, or nothing if it does not say.
  readonly atWork: (data: string) => Promise<readonly string[] | undefined>;
  // Ends the fluxd of these boxes by what it is given, and then what their agents have left running.
  readonly endAgents: (
    boxes: ReadonlySet<string>,
    endFluxd: () => Promise<void>,
  ) => Promise<EndedAgents>;
}
