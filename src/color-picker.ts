// SPDX-License-Identifier: GPL-3.0-or-later
import {paletteRows, initialColors, type PaletteTarget} from './color-palette';
import {t} from './i18n';
import type {MathPaletteColor as Swatch} from './math-color-palette';

type PickerOptions = {
  anchor: HTMLElement;
  container: HTMLElement;
  keyboard: boolean;
  target: PaletteTarget;
  changeTarget?(target: PaletteTarget): void;
  current?: string;
  used?: Iterable<string>;
  history: ColorHistory;
  canApply(target: PaletteTarget): boolean;
  canReset(target: PaletteTarget): boolean;
  apply(value: string | null, target: PaletteTarget): void;
  onClose(restoreFocus: boolean): void;
};
export type ColorHistory = Record<PaletteTarget, string[]>;
export type ColorPicker = ReturnType<typeof openColorPicker>;
const hexPattern = /^#[0-9a-f]{6}$/i;
const presetColors = new Set(paletteRows.flat().map(item => item.color));
const labelFor = (target: PaletteTarget) => t(target === 'text' ? 'Text color' : 'Background color');

// The standalone formula page doesn't load React. Keep the actual picker,
// including its keyboard and focus handling, independent of the editing model.
export function openColorPicker(options: PickerOptions) {
  const {anchor, container, history} = options;
  const document = anchor.ownerDocument;
  const win = document.defaultView!;
  const events = new win.AbortController();
  const {signal} = events;
  let target = options.target;

  function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, type: K, text?: string) {
    const element = document.createElement(type);
    if (text) element.textContent = text;
    parent.append(element);
    return element;
  }
  function button(parent: HTMLElement, label?: string) {
    const el = add(parent, 'button', label);
    el.type = 'button';
    return el;
  }
  const popup = add(container, 'div');
  popup.className = 'color-picker';
  popup.dataset.officeColors = 'popup';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', options.changeTarget ? t('Formula color') : labelFor(target));
  const header = add(popup, 'div');
  header.className = 'picker-header';
  let select: HTMLSelectElement | undefined;
  if (options.changeTarget) {
    select = add(header, 'select');
    select.setAttribute('aria-label', t('Color target'));
    for (const key of ['text', 'background'] as const) add(select, 'option', labelFor(key)).value = key;
    select.value = target;
    select.onchange = () => {
      target = select!.value === 'background' ? 'background' : 'text';
      options.changeTarget!(target);
      showTarget();
    };
  } else {
    add(header, 'strong', labelFor(target));
  }
  const reset = button(header);
  reset.onclick = () => apply(null);
  const presets = add(popup, 'div');
  presets.dataset.palette = 'presets';
  const recent = add(popup, 'div');
  recent.dataset.palette = 'recent';
  recent.setAttribute('role', 'group');
  recent.setAttribute('aria-label', t('Recent colors'));
  const custom = add(popup, 'div');
  custom.className = 'picker-custom';
  const sample = add(custom, 'input');
  sample.type = 'color';
  sample.setAttribute('aria-label', t('Custom color'));
  sample.title = t('Custom color');
  const hex = add(custom, 'input');
  hex.type = 'text';
  hex.spellcheck = false;
  hex.autocomplete = 'off';
  hex.setAttribute('aria-label', t('Hex color'));
  const accept = button(custom, t('Apply'));
  const customValue = () => hex.value.trim().replace(/^#?/, '#').toUpperCase();
  sample.oninput = () => { hex.value = sample.value.toUpperCase(); update(); };
  hex.oninput = () => {
    if (hexPattern.test(customValue())) sample.value = customValue();
    update();
  };
  hex.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); accept.click(); }
  };
  accept.onclick = () => apply(customValue());

  function close(restoreFocus = false) {
    if (signal.aborted) return;
    events.abort();
    popup.remove();
    options.onClose(restoreFocus);
  }
  function apply(color: string | null) {
    if (!options.canApply(target)) return;
    if (color === null ? !options.canReset(target) : !hexPattern.test(color)) return;
    if (color) history[target] = [color, ...history[target].filter(value => value !== color)].slice(0, 20);
    options.apply(color, target);
    close(true);
  }
  function fill(grid: HTMLElement, rows: readonly (readonly Swatch[])[]) {
    grid.replaceChildren();
    const current = options.current?.toUpperCase();
    // pink and red!25 have the same RGB. Give the grid a single tab stop.
    const selected = rows.flat().find(item => item.color === current);
    for (const colors of rows) {
      const row = add(grid, 'div');
      row.className = 'picker-row';
      for (const item of colors) {
        const {name, color} = item;
        const swatch = button(row);
        swatch.tabIndex = item === (selected ?? rows[0][0]) ? 0 : -1;
        swatch.title = name === color ? color : name + ' · ' + color;
        swatch.setAttribute('aria-label', swatch.title);
        swatch.style.backgroundColor = color;
        if (options.changeTarget) swatch.dataset.mathColor = color;
        else swatch.dataset.officeColor = color;
        swatch.dataset.colorName = name;
        if (item === selected) swatch.setAttribute('aria-pressed', 'true');
        swatch.onclick = () => apply(color);
      }
    }
    // The final grayscale row is shorter than the hue rows.
    grid.onkeydown = event => {
      const cell = event.target as HTMLButtonElement;
      const row = cell.parentElement!;
      let next: Element | null;
      if (event.key === 'ArrowLeft') next = cell.previousElementSibling;
      else if (event.key === 'ArrowRight') next = cell.nextElementSibling;
      else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const adjacent = event.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
        const column = Array.from(row.children).indexOf(cell);
        next = adjacent?.children[column] ?? adjacent?.lastElementChild ?? null;
      } else return;
      event.preventDefault();
      if (!(next instanceof win.HTMLButtonElement)) return;
      cell.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    };
  }
  function position() {
    const rect = anchor.getBoundingClientRect();
    const left = options.changeTarget ? rect.right - popup.offsetWidth : rect.left;
    const below = rect.bottom + 6;
    const top = below + popup.offsetHeight + 8 <= win.innerHeight ? below : rect.top - popup.offsetHeight - 6;
    popup.style.left = Math.max(8, Math.min(left, win.innerWidth - popup.offsetWidth - 8)) + 'px';
    popup.style.top = Math.max(8, top) + 'px';
  }
  function update() {
    const disabled = !options.canApply(target);
    reset.disabled = disabled || !options.canReset(target);
    for (const el of popup.querySelectorAll<HTMLButtonElement>('[data-palette] button')) el.disabled = disabled;
    sample.disabled = hex.disabled = disabled;
    const valid = hexPattern.test(customValue());
    hex.setAttribute('aria-invalid', String(!valid));
    accept.disabled = disabled || !valid;
  }
  function showTarget() {
    popup.dataset.target = target;
    reset.textContent = options.changeTarget
      ? t(target === 'text' ? 'Default color' : 'Remove background')
      : t(target === 'text' ? 'Default text color' : 'No background');
    const known = new Set(presetColors);
    const extras: Swatch[] = [];
    for (const value of [...history[target], ...(options.used ?? [])]) {
      const color = value.toUpperCase();
      if (!hexPattern.test(color) || known.has(color)) continue;
      known.add(color);
      extras.push({name: color, color});
      if (extras.length === 10) break;
    }
    fill(recent, extras.length ? [extras] : []);
    const current = options.current?.toUpperCase();
    hex.value = current && hexPattern.test(current) ? current : history[target][0] ?? initialColors[target];
    sample.value = hex.value;
    update();
    position();
  }
  fill(presets, paletteRows);
  showTarget();
  popup.onpointerdown = event => {
    if ((event.target as Element).closest('button')) event.preventDefault();
  };
  function closeOutside(event: Event) {
    const node = event.target as Node;
    if (!popup.contains(node) && !anchor.contains(node)) close();
  }
  document.addEventListener('pointerdown', closeOutside, {signal, capture: true});
  document.addEventListener('focusin', closeOutside, {signal, capture: true});
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close(true);
    }
  }, {signal, capture: true});
  win.addEventListener('resize', () => close(), {signal});
  document.addEventListener('scroll', event => {
    if (!popup.contains(event.target as Node)) close();
  }, {signal, capture: true});
  if (options.keyboard) (select ?? presets.querySelector<HTMLButtonElement>('[tabindex="0"]'))?.focus({preventScroll: true});
  return {close, update};
}
