import { expect, it } from 'vitest';
import { useBoardStore } from '../store/board';
import { contents, shown } from '../boardTools/model';
import type { BoardElement } from '../types';

it('retains a hidden frame’s editable child for duplication while hiding it from rendering', () => {
  const common = {
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    color: '#000',
    strokeWidth: 1,
    zIndex: 5,
    createdBy: 'author',
    version: 1,
    updatedAt: 1,
  };
  const frame: BoardElement = {
    ...common,
    id: 'frame',
    type: 'widget',
    widget: { kind: 'frame', format: 'free', title: 'Frame', hidden: true },
  };
  const child: BoardElement = { ...common, id: 'child', type: 'rect', frameId: frame.id };
  const store = useBoardStore.getState();
  store.setElements([frame, child]);
  const elements = useBoardStore.getState().elements;
  expect(shown(elements)).toEqual([frame]);
  expect(contents(elements, [frame.id])).toEqual([frame, child]);
});
