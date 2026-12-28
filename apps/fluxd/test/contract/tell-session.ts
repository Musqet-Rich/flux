import type { BoxLog } from '../box-log.ts';

const tellTurns = (box: BoxLog, session: string): string[] =>
  box.bodies('turn.ended', session).map(({ turn, how, tools, files, usage, read }) => {
    const [asked, said] = (['msg.user', 'msg.agent'] as const).map((kind) =>
      box
        .bodies(kind, session)
        .filter((one) => one.turn === turn)
        .map(({ text }) => text)
        .join(' '),
    );
    const used = (usage ?? []).map((one) => `${one.name.split('-')[1]} ${one.input}+${one.output}`);
    return [
      `${asked === '' ? 'by itself' : asked}: ${said}`,
      `${how}, read ${read?.length}, tools ${tools}, files ${files}, ${used.join(' ')}`,
    ].join(' | ');
  });

const tellState = (box: BoxLog, session: string): string => {
  const { run, why, doing, context } = box.state(session) ?? {};
  return `${run} ${why} ${doing}, context ${typeof context}`;
};

// What the log has of a session, in words that are the same for each version of the agent.
export const tellSession = (box: BoxLog, session: string): string[] => [
  ...tellTurns(box, session),
  ...box.bodies('note', session).map(({ text }) => `note: ${text}`),
  tellState(box, session),
];
