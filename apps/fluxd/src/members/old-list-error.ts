import { StartError } from '../start-error.ts';

export class OldListError extends StartError {
  constructor(path: string) {
    super(
      `the member list ${path} was written by a fluxd from before 3.0, and this one cannot read it. It was left as it is. To start as a new box, move the whole data folder away, and pair again.`,
    );
    this.name = 'OldListError';
  }
}
