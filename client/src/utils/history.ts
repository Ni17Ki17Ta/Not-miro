import type { BoardElement, HistoryEntry, Operation } from '../types';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const defaults: Record<string, unknown> = {
  fill: 'transparent',
  lineStyle: 'solid',
  fontFamily: 'Arial',
  fontSize: 16,
  zIndex: 5,
  opacity: 1,
  fillOpacity: 1,
  locked: false,
  groupId: '',
  masks: [],
  rotation: 0,
  hiddenEdges: true,
};
const metadata = new Set(['id', 'createdBy', 'version', 'updatedAt']);

export function historyOperations(
  entry: HistoryEntry,
  elements: Map<string, BoardElement>,
  undo: boolean,
  actor = '',
): Operation[] {
  if (entry.type === 'settings')
    return [{ type: 'settings', settings: undo ? entry.before : entry.after }];
  if (entry.type === 'batch')
    return (undo ? [...entry.entries].reverse() : entry.entries).flatMap((e) =>
      historyOperations(e, elements, undo, actor),
    );
  if (entry.type === 'update') {
    return (
      entry.changes ??
      (entry.previous
        ? [{ before: entry.previous, after: entry.element, flipSide: undefined }]
        : [])
    ).flatMap(({ before, after, flipSide }): Operation[] => {
      const current = elements.get(after.id);
      if (!current) return [];
      const source = undo ? after : before,
        target = undo ? before : after;
      if (
        flipSide &&
        current.widget?.kind === 'flip' &&
        source.widget?.kind === 'flip' &&
        target.widget?.kind === 'flip'
      ) {
        const rich = flipSide === 'front' ? 'frontRich' : 'backRich';
        if (
          current.locked ||
          current.widget[flipSide] !== source.widget[flipSide] ||
          !same(current.widget[rich], source.widget[rich])
        )
          return [];
        return [
          {
            type: 'update' as const,
            flipSide,
            element: {
              ...current,
              widget: {
                ...current.widget,
                [flipSide]: target.widget[flipSide],
                [rich]: target.widget[rich],
              },
            },
          },
        ];
      }
      const patch: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        const field = key as keyof BoardElement;
        // Never roll back unrelated edits or overwrite a newer collaborator's value.
        if (
          !metadata.has(key) &&
          !same(before[field], after[field]) &&
          same(current[field] ?? defaults[key], source[field] ?? defaults[key])
        )
          patch[key] = target[field] ?? defaults[key];
      }
      return Object.keys(patch).length
        ? [{ type: 'update' as const, element: { ...current, ...patch } as BoardElement }]
        : [];
    });
  }
  const adding = undo ? entry.type === 'remove' : entry.type === 'add';
  return (entry.elements ?? [entry.element]).flatMap((element): Operation[] =>
    adding
      ? elements.has(element.id)
        ? []
        : [{ type: 'add', element }]
      : elements.has(element.id)
        ? [{ type: 'remove', elementId: element.id, createdBy: actor }]
        : [],
  );
}
