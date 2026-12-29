// The secret of the link that `fluxd pair` shows, in all that is on the screen.
export const secretIn = (screen: string): string => {
  const [, secret] = /#[\w-]+\.([\w-]+)/u.exec(screen) ?? [];
  if (secret === undefined) throw new TypeError('there is no link');
  return secret;
};
