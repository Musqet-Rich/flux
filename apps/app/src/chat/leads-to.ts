import { safeLink } from './safe-link.ts';

const web = /^https?:\/\//iu;

// Whether the label is the address and nothing else, with its site as the browser reads it. `http://` may be
// missing.
const isAddress = (label: string, { href, host, protocol, pathname, search }: URL): boolean => {
  // What follows a `?` can name more people who get the e-mail.
  if (protocol === 'mailto:') return label === href || (search === '' && label === pathname);
  const start = `${protocol}//`;
  const full = web.test(label) ? label : `${start}${label}`;
  return full.toLowerCase().startsWith(`${start}${host}`) && safeLink(full) === href;
};

// Where a link leads, if its label does not say it: the site, or who gets the e-mail. A phone does not show
// it. A site whose name has letters of other alphabets is given as `xn--…`, as some of them look like
// ours. `href` has been through `safeLink`.
export const leadsTo = (label: string, href: string): string | undefined => {
  const url = new URL(href);
  if (isAddress(label.trim(), url)) return undefined;
  return url.protocol === 'mailto:' ? url.pathname + url.search : url.host;
};
