export class HistoryUnreadableError extends Error {
  // `deadLink`: the link that leads nowhere, when that is why. Mending it is up to the person.
  constructor(session: string, deadLink?: string) {
    const why = deadLink === undefined ? '' : `: the link ${deadLink} leads nowhere`;
    super(`the history of session ${session} cannot be read${why}`);
    this.name = 'HistoryUnreadableError';
  }
}
