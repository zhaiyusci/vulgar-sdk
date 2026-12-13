// SPDX-License-Identifier: GPL-3.0-or-later
/** Host capabilities belong to a mounted SDK frame, independently of the document it opens. */
const options = typeof location === 'undefined' ? undefined : new URLSearchParams(location.search);

// A single-font deployment can serve only the default, including when shared by several hosts.
const defaultFontOnly = options?.get('mathFonts') === 'default'
  || (typeof document !== 'undefined' && document.documentElement?.dataset?.mathFonts === 'default');

export const equationNumberingEnabled = options?.get('equationNumbering') !== '0';

export const hostFeatures = Object.freeze({
  mathFonts: defaultFontOnly ? 'default' : 'all',
});
