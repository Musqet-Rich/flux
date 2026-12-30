import type { Report } from '@flux/protocol';

// Whether a report asks something of its manager or the operator, and does not only inform
// (6-director, 3.3).
export const needsSomebody = ({ kind, needs }: Pick<Report, 'kind' | 'needs'>): boolean =>
  needs !== 'none' || kind === 'question' || kind === 'blocked';
