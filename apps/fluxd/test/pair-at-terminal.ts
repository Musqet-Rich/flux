import type { Running } from './fluxd-program.ts';
import { fluxdAtRelay, typedProgram } from './fluxd-program.ts';
import type { Reached } from './app-line.ts';
import type { Person } from './people.ts';
import type { Caller, RealRelay } from './real-relay.ts';
import { callBox } from './real-relay.ts';
import { secretIn } from './secret-in.ts';
import { joined } from './whole-box.ts';

export interface PairedAtTerminal {
  // The fluxd that runs on the folder, and the new device on its line.
  readonly fluxd: Running;
  readonly phone: Caller;
  // The digits that the device shows, and what was on the screen at the link and at the question.
  readonly digits: string;
  readonly link: string;
  readonly question: string;
  // All that was on the screen, once the command has ended.
  readonly screen: string;
}

// Starts fluxd as a program at this relay, and somebody at a terminal lets a new device into its box.
export const pairAtTerminal = async (
  relay: RealRelay,
  { home, folder }: { readonly home: string; readonly folder: string },
  box: Reached,
  who: Person,
): Promise<PairedAtTerminal> => {
  const phone = await callBox(relay, who, box);
  const fluxd = fluxdAtRelay(home, folder, relay.url.origin);
  await joined(phone);
  await fluxd.until('data folder');
  const terminal = typedProgram(home, folder, 'fluxd pair');
  const link = await terminal.until('Ctrl-C');
  const { pair: prove } = await phone.call();
  const { frame, digits } = await prove({ secret: secretIn(link), name: 'Phone', as: 'app' });
  phone.send(frame);
  const question = await terminal.until('Are they the same?');
  terminal.child.stdin.write('yes\n');
  const { out: screen } = await terminal.ended;
  return { fluxd, phone, digits, link, question, screen };
};
