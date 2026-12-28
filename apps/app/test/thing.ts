// As much of a page as `stayPut` touches: things of some height below each other, in a box that
// shows 100 of them and counts from its end.
export class Thing {
  height: number;
  readonly className: string;
  isConnected = true;
  readonly all: Thing[];
  readonly box: { scrollTop: number };
  constructor(height: number, all: Thing[], box: { scrollTop: number }, className = 'item') {
    this.height = height;
    this.className = className;
    this.all = all;
    this.box = box;
  }
  get classList(): { contains: (name: string) => boolean } {
    const names = this.className.split(' ');
    return { contains: (name) => names.includes(name) };
  }
  getBoundingClientRect(): { top: number; bottom: number } {
    // As of one that is not shown.
    if (this.height === 0) return { top: 0, bottom: 0 };
    const below = this.all
      .slice(this.all.indexOf(this) + 1)
      .reduce((sum, { height }) => sum + height, 0);
    const bottom = 100 - below - this.box.scrollTop;
    return { top: bottom - this.height, bottom };
  }
  get previousElementSibling(): Thing | null {
    return this.all[this.all.indexOf(this) - 1] ?? null;
  }
  hasChildNodes(): boolean {
    return this.height > 0;
  }
  contains(other: unknown): boolean {
    return other === this;
  }
}
