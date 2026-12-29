import type { ReactElement } from 'react';

// One by one for a screen reader, which would else read them as one number.
export const Digits = ({ digits }: { digits: string }): ReactElement => (
  <p className="digits">
    <span aria-hidden="true">{digits}</span>
    <span className="unseen">{digits.replaceAll(/\d(?=\d)/gu, '$& ')}</span>
  </p>
);
