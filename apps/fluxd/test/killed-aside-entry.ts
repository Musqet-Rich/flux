import { killsAt } from './kill-in-aside.ts';
// oxlint-disable-next-line import/no-unassigned-import -- it is a program, and gives nothing
import '../src/index.ts';

// fluxd as a release has it, but that it is killed at a step of `fluxd data aside`, and all that was
// started at that terminal with it. The first of these is done first.

export { killsAt };
