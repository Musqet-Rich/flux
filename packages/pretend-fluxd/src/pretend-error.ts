// A mistake in the pretend fluxd itself: it was about to say something no box may say.
export class PretendError extends Error {
  constructor(text: string) {
    super(`pretend fluxd: ${text}`);
    this.name = 'PretendError';
  }
}
