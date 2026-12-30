import type { Question, Questions } from '../connection/seam.ts';

const isAsked = (question: Question, member: string): boolean =>
  question.is === 'new' && question.member.id === member;

// Says "Keep" for the device that the operator has just let in on this app, digits and all, so that
// they are not asked about it again (3-security, 2.4). Its record may come a moment later. Only for a
// device: a box is always asked about, as "Keep" lets it have a say in who is a member.
export const keepLetIn = (questions: Questions, member: string): void => {
  const look = (): void => {
    const question = questions.now().find((one) => isAsked(one, member));
    if (question?.is !== 'new') return;
    stop();
    if (question.member.type === 'app' && !question.isLeft) {
      questions.answer({ is: 'keep', member });
    }
  };
  const stop = questions.watch(look);
  look();
};
