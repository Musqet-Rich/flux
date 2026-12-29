import type { ReactElement, ReactNode } from 'react';

// A link that somebody wrote. `href` has been through `safeLink`.
export const SafeLink = ({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}): ReactElement => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);
