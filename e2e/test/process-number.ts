// A process by its number, as a file, `ps` or Node tells it. Every number that a signal may go to
// comes from here: 0 is the whole group of whoever runs the test, a negative one another group, and 1 the
// first process of the machine. So anything but a whole number above 1 fails the test.
export const processNumber = (told: string | number | undefined): number => {
  const text = String(told).trim();
  const pid = /^[1-9]\d*$/u.test(text) ? Number(text) : 0;
  if (pid <= 1 || !Number.isSafeInteger(pid)) {
    throw new TypeError(`"${text}" is not the number of a process`);
  }
  return pid;
};
