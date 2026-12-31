import { BuildError } from '../build-error.ts';

// GitHub, or another computer, gave no answer. So nothing is known: neither that something is wrong
// there, nor that what was asked for was not done.
export class NoAnswer extends BuildError {
  override name = 'NoAnswer';
}
