import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import type { LineText } from '../page/line-text.ts';
import { Banner } from './Banner.tsx';
import { LinkField } from './LinkField.tsx';
import { MemberQuestions } from './MemberQuestions.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'questions' | 'takeLink'>;
  banner: LineText['banner'];
}

// What goes for the whole page, above both screens.
export const PageTop = ({
  parts: { connection, questions, takeLink },
  banner,
}: Props): ReactElement => (
  <>
    <Banner banner={banner} tryNow={connection.tryNow} />
    {banner?.takesLink && takeLink ? <LinkField take={takeLink} /> : null}
    <MemberQuestions questions={questions} values={connection.values} tryNow={connection.tryNow} />
  </>
);
