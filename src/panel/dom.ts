export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`The page has no element ${id}.`);
  return found as T;
}

/** Make an element from its properties, attributes and children. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in made && key !== 'style') Object.assign(made, { [key]: value });
    else made.setAttribute(key, String(value));
  }
  made.append(...children);
  return made;
}

const watchers: (() => void)[] = [];

/** Run a function now and after every change, to keep a label or a lamp up to date. */
export const watch = (update: () => void): void => { watchers.push(update); };
export const refresh = (): void => { for (const update of watchers) update(); };

export function key(label: string, press: () => void, props: Record<string, unknown> = {}): HTMLButtonElement {
  const made = el('button', { type: 'button', className: 'key', textContent: label, ...props });
  made.addEventListener('click', () => { press(); refresh(); });
  return made;
}

let toastTimer = 0;
/** Show a short message on the screen of the scope. */
export function toast(message: string, done?: () => void): void {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $('toast').hidden = true; done?.(); }, 1500);
}
