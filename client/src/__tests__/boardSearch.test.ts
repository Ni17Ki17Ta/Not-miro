import { expect, it } from 'vitest';
import { searchObjects } from '../boardTools/search';
import type { BoardElement } from '../types';

const base: BoardElement = {
  id: 'card',
  type: 'widget',
  x: 0,
  y: 0,
  width: 200,
  height: 140,
  color: '#302e2b',
  strokeWidth: 1,
  zIndex: 5,
  createdBy: 'owner',
  version: 1,
  updatedAt: 0,
};

it('matches both flip faces, object types and file names within the visible board', () => {
  const items: BoardElement[] = [
    {
      ...base,
      widget: { kind: 'flip', title: 'Card', front: 'Светлый', back: 'Тёмный', flipped: false },
    },
    {
      ...base,
      id: 'hidden',
      widget: { kind: 'frame', title: 'Заметка скрыта', format: 'free', hidden: true },
    },
    { ...base, id: 'secret', frameId: 'hidden', type: 'text', text: 'Тёмный лес' },
    {
      ...base,
      id: 'file',
      widget: {
        kind: 'file',
        title: 'Учебный договор.docx',
        assetId: 'test',
        mime: 'text/plain',
        preview: false,
        page: 0,
        total: 0,
        bookmark: false,
      },
    },
  ];
  const board = new Map(items.map((item) => [item.id, item]));
  expect(searchObjects(board, '', 'ТЕМН')).toMatchObject([{ id: 'card', side: 'back' }]);
  expect(searchObjects(board, '', 'ветл')).toMatchObject([{ id: 'card', side: 'front' }]);
  expect(searchObjects(board, '', 'флип-карточка')).toMatchObject([{ id: 'card' }]);
  expect(searchObjects(board, '', 'оговор')).toMatchObject([
    { id: 'file', snippet: 'Учебный договор.docx' },
  ]);
});
