// SPDX-License-Identifier: GPL-3.0-or-later

const pages = {
  block: { title: 'Content block editor', api: 'vulgarEditor', method: 'exportBlock' },
  'block-renderer': { title: 'Content block renderer', api: 'vulgarBlockRenderer', method: 'render' },
  document: { title: 'Document editor', api: 'vulgarEditor', method: 'captureLayout' },
  formula: { title: 'Formula editor', api: 'vulgarEditor', method: 'latex' },
  render: { title: 'Print renderer', api: 'vulgarRenderer', method: 'document' },
  'render-svg': { title: 'SVG renderer', api: 'vulgarSvgRenderer', method: 'formula' },
};

function connect(frame, api) {
  // Removing an iframe stops its timers and resource loads. A render waiting
  // on them may never settle, so keep its cancellation in the host realm.
  const pending = new Set();
  const disposed = () => new Error('The SDK frame has been disposed.');
  const handle = {
    version: api.version,
    frame,
    dispose() {
      if (!api) return;
      const active = api;
      api = null;
      for (const reject of pending) reject(disposed());
      pending.clear();
      try {
        active.dispose?.();
      } finally {
        frame.remove();
      }
    },
  };
  for (const method of Object.keys(api)) {
    if (method === 'dispose' || typeof api[method] !== 'function') continue;
    handle[method] = (...args) => {
      if (!api) throw disposed();
      const result = api[method](...args);
      if (typeof result?.then !== 'function') return result;
      return new Promise((resolve, reject) => {
        if (api) pending.add(reject);
        else reject(disposed());
        Promise.resolve(result).then(
          value => { pending.delete(reject); resolve(value); },
          error => { pending.delete(reject); reject(error); },
        );
      });
    };
  }
  return handle;
}

async function openFrame(container, page, { baseUrl = './assets/', locale, features, timeoutMs = 30000, signal } = {}) {
  signal?.throwIfAborted();
  if (!container?.isConnected) throw new Error('Mount the SDK in a connected element.');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) {
    throw new RangeError('Invalid SDK loading timeout.');
  }
  const doc = container.ownerDocument;
  const base = new URL(baseUrl, doc.baseURI);
  if (base.origin !== doc.location.origin || base.protocol === 'file:') {
    throw new Error('Serve the SDK assets from the same origin as the host page.');
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const { title, api: name, method } = pages[page];
  const frame = doc.createElement('iframe');
  frame.title = title;
  const url = new URL((page === 'block-renderer' ? 'block' : page) + '.html', base);
  if (page === 'block-renderer') url.searchParams.set('renderOnly', '1');
  if (locale !== undefined) {
    if (locale !== 'en' && locale !== 'zh-CN') throw new RangeError('Unsupported SDK locale.');
    url.searchParams.set('locale', locale);
  }
  if (features !== undefined) {
    if (features === null || typeof features !== 'object' || Array.isArray(features)) {
      throw new TypeError('Expected a features object.');
    }
    if (features.equationNumbering !== undefined) {
      if (typeof features.equationNumbering !== 'boolean') {
        throw new TypeError('features.equationNumbering must be a boolean.');
      }
      url.searchParams.set('equationNumbering', features.equationNumbering ? '1' : '0');
    }
    if (features.mathFonts !== undefined) {
      if (features.mathFonts !== 'all' && features.mathFonts !== 'default') {
        throw new TypeError("features.mathFonts must be 'default' or 'all'.");
      }
      url.searchParams.set('mathFonts', features.mathFonts);
    }
  }
  frame.src = url.href;
  if (name === 'vulgarEditor') {
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
  } else {
    // Keep an actual layout viewport for browser text and formula measurements.
    frame.style.cssText = 'position:fixed;left:-20000px;top:0;width:1024px;height:768px;border:0;visibility:hidden;pointer-events:none';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
  }

  let timeout, abort;
  try {
    const api = await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      timeout = setTimeout(() => reject(new Error(title + ' timed out while loading.')), timeoutMs);
      frame.onerror = () => reject(new Error('Failed to load ' + frame.src));
      frame.onload = async () => {
        try {
          const instance = frame.contentWindow?.[name];
          if (instance?.version !== 1 || typeof instance[method] !== 'function') {
            throw new Error('Expected the version 1 ' + title + ' API at ' + frame.src);
          }
          if (name === 'vulgarEditor') await instance.settle();
          resolve(instance);
        } catch (error) {
          reject(error);
        }
      };
      container.append(frame);
    });
    return connect(frame, api);
  } catch (error) {
    frame.remove();
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
    frame.onload = frame.onerror = null;
  }
}

export function mountBlockEditor(container, options) {
  return openFrame(container, 'block', options);
}

export function createBlockRenderer(options) {
  return openFrame(document.body, 'block-renderer', options);
}

export function mountDocumentEditor(container, options) {
  return openFrame(container, 'document', options);
}

export function mountFormulaEditor(container, options) {
  return openFrame(container, 'formula', options);
}

export function createPrintRenderer(options) {
  return openFrame(document.body, 'render', options);
}

export function createSvgRenderer(options) {
  return openFrame(document.body, 'render-svg', options);
}
