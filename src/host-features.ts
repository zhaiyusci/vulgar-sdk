// SPDX-License-Identifier: GPL-3.0-or-later
/** Host capabilities belong to a mounted SDK frame, independently of the document it opens. */
export const equationNumberingEnabled =
  typeof location === 'undefined' || new URLSearchParams(location.search).get('equationNumbering') !== '0';
