import { DatabaseSync } from 'node:sqlite';

// As a bad disk would. Gives the good ones.
export const spoil = ({ file }: { file: string }, ...words: string[]): string[] => {
  const db = new DatabaseSync(file);
  const good = words.map((word) =>
    String(db.prepare('SELECT text FROM entries WHERE instr(text, ?) > 0').get(word)?.['text']),
  );
  for (const word of words) {
    db.prepare("UPDATE entries SET text = '{' WHERE instr(text, ?) > 0").run(word);
  }
  db.close();
  return good;
};
