// Menus that open over the page, which the page of a test does not have: whether one is open, and that it
// tells when it closes. Not a test itself.
const open = new WeakSet<Element>();

const tell = (element: Element, newState: string): void => {
  element.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState }));
};

export const popovers = {
  isOpen: (element: Element): boolean => open.has(element),
  add: (): void => {
    Object.assign(HTMLElement.prototype, {
      showPopover(this: HTMLElement) {
        open.add(this);
        tell(this, 'open');
      },
      hidePopover(this: HTMLElement) {
        if (open.delete(this)) tell(this, 'closed');
      },
    });
  },
};
