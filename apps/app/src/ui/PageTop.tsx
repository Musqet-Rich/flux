import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import type { LineText } from '../page/line-text.ts';
import { Banner } from './Banner.tsx';
import { MemberQuestions } from './MemberQuestions.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'questions'>;
  banner: LineText['banner'];
}

// What goes for the whole page, above both screens.
export const PageTop = ({ parts: { connection, questions }, banner }: Props): ReactElement => (
  <>
    <Banner banner={banner} tryNow={connection.tryNow} />
    <MemberQuestions questions={questions} tryNow={connection.tryNow} />
  </>
);
