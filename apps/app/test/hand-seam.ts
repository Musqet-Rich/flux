// A way to a box played by hand. Not a test itself.
import type { Line, LineEvents, Seam } from '../src/connection/seam.ts';
import { HandLine } from './hand-line.ts';

export class HandSeam implements Seam {
  readonly lines: HandLine[] = [];
  // The question for a list that no line answers by itself.
  leaves: string | undefined;
  // Who is in the network, if there is such a thing.
  readonly members: Seam['members'];
  readonly membership: Seam['membership'];
  // What each line was to avoid.
  readonly avoided: (readonly string[])[] = [];

  constructor({ members, membership }: Pick<Seam, 'members' | 'membership'> = {}) {
    this.members = members;
    this.membership = membership;
  }

  readonly open = (events: LineEvents, avoid: readonly string[] = []): Line => {
    this.avoided.push(avoid);
    const line = new HandLine(events, () => this.leaves);
    this.lines.push(line);
    return line;
  };

  get line(): HandLine {
    const last = this.lines.at(-1);
    if (last === undefined) throw new Error('no line was opened');
    return last;
  }
}
