const isAllowed = /^(?:https?:\/\/|mailto:)[^/]/iu;
// The browser drops some of these from an address, so that `java\nscript:` would be one.
const hidden = /\p{Cc}/u;

// Where a link may lead: the web, or a new e-mail. Anything else, such as `javascript:` or `file:`,
// stays text. So does an address with a user name in it: `https://bank.example@evil.example/` reads
// as the first site and leads to the second.
export const safeLink = (address: string): string | undefined => {
  if (!isAllowed.test(address) || hidden.test(address) || !URL.canParse(address)) return undefined;
  const { href, username, password } = new URL(address);
  return username === '' && password === '' ? href : undefined;
};
