/* eslint-disable @typescript-eslint/no-explicit-any */
/** A page with just what the hub's own screens use, for tests: no layout, no drawing. */
class FakeNode {
  childNodes: any[] = [];
  parentNode: any = null;
  private readonly listeners: Record<string, Array<(event: any) => void>> = {};
  append(...kids: any[]): void {
    for (const kid of kids) {
      const node = typeof kid === 'string' ? new FakeText(kid) : kid;
      node.remove();
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }
  replaceChildren(...kids: any[]): void {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    this.append(...kids);
  }
  replaceWith(node: any): void {
    const parent = this.parentNode;
    if (!parent) return;
    parent.childNodes[parent.childNodes.indexOf(this)] = node;
    node.parentNode = parent;
    this.parentNode = null;
  }
  remove(): void {
    if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((child: any) => child !== this);
    this.parentNode = null;
  }
  get isConnected(): boolean {
    let node: any = this;
    while (node.parentNode) node = node.parentNode;
    return node === document.body;
  }
  addEventListener(type: string, listener: (event: any) => void): void {
    (this.listeners[type] ??= []).push(listener);
  }
  removeEventListener(): void {}
  dispatch(type: string): void {
    for (const listener of this.listeners[type] ?? []) listener({ target: this, preventDefault() {}, stopPropagation() {} });
  }
  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join('');
  }
  set textContent(value: string) {
    this.replaceChildren(...(value === '' ? [] : [String(value)]));
  }
  contains(node: any): boolean {
    for (let one = node; one; one = one.parentNode) if (one === this) return true;
    return false;
  }
}
class FakeText extends FakeNode {
  constructor(private readonly value: string) {
    super();
  }
  get textContent(): string {
    return this.value;
  }
}
export class FakeElement extends FakeNode {
  tagName: string;
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  className = '';
  value = '';
  disabled = false;
  open = false;
  style = { setProperty() {}, removeProperty() {} };
  constructor(tag: string) {
    super();
    this.tagName = tag.toUpperCase();
  }
  get classList(): any {
    const names = (): string[] => this.className.split(' ').filter(Boolean);
    const set = (name: string, on: boolean): void => void (this.className = [...names().filter((one) => one !== name), ...(on ? [name] : [])].join(' '));
    return {
      add: (...all: string[]) => all.forEach((name) => set(name, true)),
      remove: (...all: string[]) => all.forEach((name) => set(name, false)),
      toggle: (name: string, on?: boolean) => set(name, on ?? !names().includes(name)),
      contains: (name: string) => names().includes(name),
    };
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = String(value);
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
  removeAttribute(name: string): void {
    delete this.attrs[name];
  }
  hasAttribute(name: string): boolean {
    return name in this.attrs;
  }
  click(): void {
    if (!this.disabled) this.dispatch('click');
  }
  focus(): void {
    document.activeElement = this;
  }
  blur(): void {}
  scrollIntoView(): void {}
  get options(): any[] {
    return this.childNodes;
  }
  tag(name: string): FakeElement[] {
    return this.childNodes.flatMap((child) => (child instanceof FakeElement ? [...(child.tagName === name.toUpperCase() ? [child] : []), ...child.tag(name)] : []));
  }
  /** Only a plain tag name is understood. */
  querySelectorAll(selector: string): FakeElement[] {
    return /^[a-z]+$/.test(selector) ? this.tag(selector) : [];
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  getBoundingClientRect(): object {
    return { left: 0, top: 0, width: 100, height: 20 };
  }
}
export const document: any = {
  createElement: (tag: string) => new FakeElement(tag),
  createElementNS: (_space: string, tag: string) => new FakeElement(tag),
  documentElement: Object.assign(new FakeElement('html'), { lang: 'pt-BR' }),
  body: new FakeElement('body'),
  activeElement: null,
  hidden: false,
  addEventListener() {},
  getElementById: () => null,
};
/** Puts it in the place of the browser's page, before the screens are loaded. */
export function installFakeDom(): void {
  const page = globalThis as any;
  Object.assign(page, { document, window: page, HTMLElement: FakeElement, Node: FakeNode });
  page.Option = class extends FakeElement {
    selected: boolean;
    constructor(text: string, value: string, _default?: boolean, selected = false) {
      super('option');
      this.textContent = text;
      this.value = value;
      this.selected = selected;
    }
  };
  page.addEventListener ??= () => {};
}
