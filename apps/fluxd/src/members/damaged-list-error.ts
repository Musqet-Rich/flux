import { StartError } from '../start-error.ts';

export class DamagedListError extends StartError {
  constructor(path: string) {
    super(
      `the member list ${path} is damaged. Put it back from a backup: without it this box could serve somebody who was removed.`,
    );
    this.name = 'DamagedListError';
  }
}
