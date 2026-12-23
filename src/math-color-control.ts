// SPDX-License-Identifier: GPL-3.0-or-later
import {t} from './i18n';
import {initialColors, type PaletteTarget} from './color-palette';
import {openColorPicker, type ColorHistory, type ColorPicker} from './color-picker';

/** Selection formatting only. Formula state and MathJax remain the owner's job. */
export function createMathColorControl(options: {
  mount: HTMLElement;
  panel: HTMLElement;
  canApply(target: PaletteTarget): boolean;
  canReset(target: PaletteTarget): boolean;
  apply(color: string | null, target: PaletteTarget): void;
  focus(): void;
}) {
  const {mount, panel} = options;
  const document = mount.ownerDocument;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'math-color-button';
  button.title = t('Formula color');
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  const icon = document.createElement('span');
  icon.textContent = 'A';
  icon.setAttribute('aria-hidden', 'true');
  icon.style.borderBottomColor = initialColors.text;
  button.append(icon);
  mount.append(button);

  let picker: ColorPicker | undefined;
  let target: PaletteTarget = 'text';
  const history: ColorHistory = {text: [], background: []};
  const close = () => picker?.close();
  const hasAvailableTarget = () => options.canApply('text') || options.canApply('background');
  button.onpointerdown = event => event.preventDefault();
  button.onclick = event => {
    if (picker) return picker.close(true);
    if (!hasAvailableTarget()) return;
    if (!options.canApply(target)) target = target === 'text' ? 'background' : 'text';
    picker = openColorPicker({
      anchor: button, container: panel, keyboard: event.detail === 0, target, history,
      changeTarget(value) { target = value; },
      canApply: options.canApply,
      canReset: options.canReset,
      apply: options.apply,
      onClose(restoreFocus) {
        picker = undefined;
        button.setAttribute('aria-expanded', 'false');
        icon.style.borderBottomColor = history[target][0] ?? initialColors[target];
        if (restoreFocus) options.focus();
      },
    });
    button.setAttribute('aria-expanded', 'true');
  };
  return {
    update() {
      button.disabled = !hasAvailableTarget();
      if (button.disabled) close();
      else picker?.update();
    },
    close,
    dispose() { close(); button.remove(); },
  };
}
