import { StartError } from '../start-error.ts';

export class OldListError extends StartError {
  constructor(path: string) {
    super(
      `the member list ${path} is from a fluxd before 3.0, or damaged, and cannot be read. It was left as it is. Put it back from a backup. Only if there is none, move the whole data folder away to start as a new box, and pair again.`,
    );
    this.name = 'OldListError';
  }
}
