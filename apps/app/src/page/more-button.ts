// Finds the button for more of a session in the list, also once its row was made anew in another part.
export const moreButton = (session: string): string => `[data-session="${session}"] > .row > .ico`;
