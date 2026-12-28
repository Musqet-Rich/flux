export class SettingError extends Error {
  constructor(name: string, wanted: string) {
    super(`${name} has to be ${wanted}`);
    this.name = 'SettingError';
  }
}
