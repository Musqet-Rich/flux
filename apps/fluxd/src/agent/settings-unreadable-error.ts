export class SettingsUnreadableError extends Error {
  // Takes the place, never what is in it.
  constructor(path: string) {
    super(`the settings in ${path} cannot be read`);
    this.name = 'SettingsUnreadableError';
  }
}
