export class LinkedFolderError extends Error {
  constructor(link: string) {
    super(`nothing behind the link ${link} is deleted`);
    this.name = 'LinkedFolderError';
  }
}
