export class V2FolderError extends Error {
  constructor(folder: string) {
    super(`FLUXD_DATA is ${folder}, which is V2's data folder or inside it; choose another one`);
    this.name = 'V2FolderError';
  }
}
