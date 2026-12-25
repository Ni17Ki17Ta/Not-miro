import { allows } from '../../../server/src/services/accessPolicy';
import { updateContainer, isFrame, frameAt } from '../boardTools/model';
import type { BoardElement as El, HistoryEntry, Operation } from '../types';
import { useBoardStore } from '../store/board';
import { toast } from '../components/Toasts';
import { bounds, splitStroke, hitEraser, localPoint } from '../drawing';
import type { Point } from '../utils/drawing';
import type { WorkspaceSettings, Rect } from '../workspace/settings';
import { elementSchema } from '../../../server/src/socket/operationSchema';

export type Edit = {
  add?: El[];
  remove?: El[];
  update?: El[];
  settings?: WorkspaceSettings;
  flipSide?: import('../../../server/src/socket/widgetSchema').FlipSide;
};
export type Commit = (edit: Edit) => boolean;
export const state = useBoardStore.getState;
export const editable = (e: El, user: string) =>
  allows(state().role, 'editor') && (state().isOwner || e.createdBy === user);
export const selection = () => state().selectedIds.flatMap((id) => state().elements.get(id) ?? []);
export function createCommit(user: string, send: (op: Operation) => void): Commit {
  return ({ add = [], remove = [], update = [], settings, flipSide }) => {
    const s = state();
    if (!allows(s.role, 'editor')) {
      toast.error('Требуются права редактора');
      return false;
    }
    if (!s.ready || s.connection !== 'connected') {
      toast.error('Дождитесь подключения к доске');
      return false;
    }
    if (
      [...add, ...update].some(
        (e) =>
          !elementSchema.safeParse(e).success ||
          new TextEncoder().encode(JSON.stringify(e)).length > 2_800_000,
      )
    ) {
      toast.error('Слишком сложный объект или недопустимые параметры');
      return false;
    }
    const movingFrames = new Set(update.filter(isFrame).map((el) => el.id));
    update = update.map((el) => {
      const previous = s.elements.get(el.id);
      if (
        !previous ||
        movingFrames.has(el.frameId ?? '') ||
        (el.x === previous.x && el.y === previous.y)
      )
        return el;
      return updateContainer(el, s.elements);
    });
    const removedFrames = new Set(remove.filter(isFrame).map((el) => el.id));
    const pending = new Set(update.map((el) => el.id)),
      deleted = new Set(remove.map((el) => el.id));
    const frames = add.filter(isFrame);
    for (const el of s.elements.values()) {
      if (isFrame(el) || pending.has(el.id) || deleted.has(el.id) || !editable(el, user)) continue;
      if (el.frameId && removedFrames.has(el.frameId)) {
        update.push({ ...el, frameId: '' });
        continue;
      }
      if (!el.frameId && frames.length) {
        const b = bounds(el),
          f = frameAt(frames, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
        if (f) update.push({ ...el, frameId: f.id });
      }
    }
    add = add.map((el) => (el.frameId || isFrame(el) ? el : updateContainer(el, s.elements)));
    const entries: HistoryEntry[] = [];
    const ops: Operation[] = [];
    remove = remove.filter(
      (e) =>
        s.elements.has(e.id) &&
        !(e.locked && e.widget?.kind === 'flip') &&
        (editable(e, user) || allows(s.role, s.permissions.removeOthers)),
    );
    if (remove.length) {
      entries.push({ type: 'remove', element: remove[0], elements: remove });
      for (const e of remove) ops.push({ type: 'remove', elementId: e.id, createdBy: user });
    }
    const changes = update.flatMap((after) => {
      const before = s.elements.get(after.id);
      if (!before || !editable(before, user) || JSON.stringify(before) === JSON.stringify(after))
        return [];
      ops.push({ type: 'update', element: after, ...(flipSide && { flipSide }) });
      return [{ before, after, flipSide }];
    });
    if (changes.length) entries.push({ type: 'update', element: changes[0].after, changes });
    if (add.length) {
      entries.push({ type: 'add', element: add[0], elements: add });
      for (const element of add) ops.push({ type: 'add', element });
    }
    if (settings && s.isOwner) {
      entries.push({ type: 'settings', before: s.settings, after: settings });
      ops.push({ type: 'settings', settings });
    }
    if (!entries.length) return false;
    s.applyOperations(ops);
    s.pushHistory(entries.length === 1 ? entries[0] : { type: 'batch', entries });
    ops.forEach(send);
    return true;
  };
}

export function union(boxes: Rect[]): Rect {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity;
  for (const a of boxes) {
    x = Math.min(x, a.x);
    y = Math.min(y, a.y);
    r = Math.max(r, a.x + a.width);
    b = Math.max(b, a.y + a.height);
  }
  return boxes.length ? { x, y, width: r - x, height: b - y } : { x: 0, y: 0, width: 0, height: 0 };
}
export function overlaps(a: Rect, b: Rect) {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}
export function erase(trail: Point[], user: string): Edit {
  const { strokeWidth, options, elements } = state(),
    radius = strokeWidth / 2;
  const box = union(
    trail.map((p) => ({ x: p.x - radius, y: p.y - radius, width: 2 * radius, height: 2 * radius })),
  );
  const add: El[] = [],
    remove: El[] = [],
    update: El[] = [];
  for (const el of elements.values()) {
    if (!editable(el, user) || el.locked || !overlaps(box, bounds(el))) continue;
    if (
      options.eraserMode === 'partial' &&
      ['pen', 'line', 'polyline'].includes(el.type) &&
      !['brush', 'calligraphy', 'pencil'].includes(el.brush ?? '') &&
      el.lineStyle !== 'wavy' &&
      el.shape !== 'curve'
    ) {
      const parts = splitStroke(el, trail, radius);
      if (parts) {
        remove.push(el);
        add.push(...parts);
      }
    } else if (hitEraser(el, trail, radius)) {
      if (options.eraserMode === 'object') remove.push(el);
      else {
        const points = trail.flatMap((p) => {
          const q = localPoint(el, p);
          return [q.x, q.y];
        });
        update.push({ ...el, masks: [...(el.masks ?? []), { points, radius }] });
      }
    }
  }
  return { add, remove, update };
}

export function align(items: El[], dx: number, dy: number, skip: boolean) {
  const s = state(),
    view = s.viewport,
    box = union(items.map(bounds));
  let gx: number | undefined, gy: number | undefined;
  if (!skip && s.settings.snapGrid) {
    const step = s.settings.cell;
    dx = Math.round((items[0].x + dx) / step) * step - items[0].x;
    dy = Math.round((items[0].y + dy) / step) * step - items[0].y;
  } else if (!skip && (s.personal.guides || s.personal.snapObjects)) {
    const ids = new Set(items.map((el) => el.id));
    let ax = 6 / view.scale,
      ay = ax;
    for (const other of s.elements.values()) {
      if (ids.has(other.id)) continue;
      const b = bounds(other);
      for (const k of [0, 0.5, 1])
        for (const j of [0, 0.5, 1]) {
          const x = b.x + b.width * k,
            y = b.y + b.height * k;
          const mx = x - (box.x + dx + box.width * j),
            my = y - (box.y + dy + box.height * j);
          if (Math.abs(mx) < Math.abs(ax)) {
            ax = mx;
            gx = x;
          }
          if (Math.abs(my) < Math.abs(ay)) {
            ay = my;
            gy = y;
          }
        }
    }
    if (s.personal.snapObjects) {
      if (gx !== undefined) dx += ax;
      if (gy !== undefined) dy += ay;
    }
  }
  return {
    preview: items.map((e) => ({ ...e, x: e.x + dx, y: e.y + dy })),
    guides: s.personal.guides ? { gx, gy } : {},
  };
}
