// SPDX-License-Identifier: GPL-3.0-or-later
export function download(name, value, type) {
  const url = URL.createObjectURL(new Blob([value], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// A shortcut inside an editor iframe otherwise prints the surrounding UI.
export function bindPrintShortcut(button, view = window) {
  view.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented || event.shiftKey || event.altKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'p') return;
    event.preventDefault();
    if (!event.repeat) button.click();
  });
}

let printView;
// The browser needs a document with its own @page rules. Create it only
// when printing, using the exact HTML the editor would download.
export async function printSheet(html) {
  printView?.remove();
  const frame = document.createElement('iframe');
  printView = frame;
  function release() {
    frame.remove();
    if (printView === frame) printView = undefined;
  }
  frame.title = '打印文档';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.cssText = 'position:fixed;left:-20000px;top:0;border:0;pointer-events:none';
  try {
    await new Promise((resolve, reject) => {
      frame.onload = resolve;
      frame.onerror = () => reject(Error('无法加载打印文档'));
      frame.srcdoc = html;
      document.body.append(frame);
    });
    await frame.contentDocument.fonts.ready;
    frame.contentWindow.addEventListener('afterprint', release, {once: true});
    frame.contentWindow.print();
  } catch (error) {
    release();
    throw error;
  }
}
