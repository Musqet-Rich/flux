// What a person can do where fluxd cannot set a box aside by itself.
export const byHand = (folder: string): string =>
  `stop fluxd and move all that is in ${folder}, but for \`worktrees\` and \`files\`, to another place by hand, or go on with the fluxd that wrote it. If one of these two is a link, move the link away as well until the new box has started once.`;
