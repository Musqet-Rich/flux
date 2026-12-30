import type { Report } from '@flux/protocol';

type Weighed = Pick<Report, 'kind' | 'needs'>;

const isQuestion = ({ kind }: Weighed): boolean => kind === 'question' || kind === 'blocked';

// Somebody has to do something for it. In a wake these come first.
const needsSomebody = (report: Weighed): boolean => isQuestion(report) || report.needs !== 'none';

// Whether it wakes its manager, as long as nobody stopped the session. One that does not only informs.
const wakes = (report: Weighed): boolean => report.kind !== 'progress' || report.needs !== 'none';

// The longer pause between wakes does not hold it back.
const isUrgent = (report: Weighed): boolean => isQuestion(report) || report.needs === 'operator';

// What a report is to its manager (6-director, 3.3).
export const reportWeight = { isQuestion, needsSomebody, wakes, isUrgent };
