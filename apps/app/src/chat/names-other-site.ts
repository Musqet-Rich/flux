// Has an address in it: with `https://` or `www.` anywhere, or nothing but a name that ends as those
// of sites do. `README.md` and `index.ts` are none.
const written = /(?:https?:\/\/|www\.)(?:[^\s/?#@]*@)?(?<site>[^\s/?#:@)\]]+)/iu;
const bare =
  /^(?<site>(?:[\p{L}\p{N}-]+\.)+(?:com|org|net|gov|edu|io|dev|app|ai|co|me|uk|eu|de))(?:[/?#:]\S*)?$/iu;
// Letters that nobody sees.
const unseen = /\p{Cf}/gu;

const plainSite = (site: string): string => site.toLowerCase().replace(/^www\./u, '');

// Whether the label of a link says that it leads to one site while it leads to another.
export const namesOtherSite = (label: string, href: string): boolean => {
  const shown = label.replaceAll(unseen, '').trim();
  const site = (written.exec(shown) ?? bare.exec(shown))?.groups?.['site'];
  if (site === undefined) return false;
  const named = `https://${site}`;
  const said = plainSite(URL.canParse(named) ? new URL(named).hostname : site);
  const real = plainSite(new URL(href).hostname);
  return real !== said && !real.endsWith(`.${said}`);
};
