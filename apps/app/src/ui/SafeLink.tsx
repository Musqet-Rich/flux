import type { ReactElement, ReactNode } from 'react';

interface Props {
  href: string;
  // Said behind it, if its label does not say it.
  leadsTo?: string | undefined;
  children: ReactNode;
}

// A link that somebody wrote. `href` has been through `safeLink`.
export const SafeLink = ({ href, leadsTo, children }: Props): ReactElement => {
  const link = (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
  if (leadsTo === undefined) return link;
  // One thing for the order of the words, or between two links a site could stand beside the wrong one. No
  // `dir` and no `bdi`, as it goes the way of the sentence and not of its label.
  return (
    <span className="link-and-site">
      {link}{' '}
      <bdi className="muted" dir="ltr">
        ({leadsTo})
      </bdi>
    </span>
  );
};
