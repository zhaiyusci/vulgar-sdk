'use client';

import { isOrderedList } from '@platejs/list';
import type { TListElement } from 'platejs';
import type { RenderNodeWrapper } from 'platejs/react';

export const BlockList: RenderNodeWrapper = ({ element }) => {
  if (!isOrderedList(element)) return;

  const { listStart, listStyleType } = element as TListElement;
  // Older documents retain their stored completion state and display a plain bullet.
  if (listStyleType === 'todo') {
    return ({ children }) => <ul className="relative m-0 p-0" style={{ listStyleType: 'disc' }}><li role="listitem">{children}</li></ul>;
  }

  return ({ children }) => (
    <ol className="relative m-0 p-0" style={{ listStyleType }} start={listStart}>
      <li>{children}</li>
    </ol>
  );
};
