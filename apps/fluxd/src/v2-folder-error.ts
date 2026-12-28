import { StartError } from './start-error.ts';

export class V2FolderError extends StartError {
  constructor(folder: string) {
    super(`FLUXD_DATA is ${folder}, which is V2's data folder or inside it; choose another one`);
    this.name = 'V2FolderError';
  }
}
