import { moveByWheel } from '../canvas/wheel';
import { TextControls } from './TextControls';
import { replaceText } from '../workspace/richText';
import type { TextRange } from '../workspace/richText';
import { diceDuration, wheelDuration } from '../../../server/src/socket/gameTiming';
import { getSocket } from '../socket/client';
import { contents, day, formats, timelineScale } from '../boardTools/model';
import { useEffect, useRef, useState } from 'react';
import { useBoardStore } from '../store/board';
import type { BoardElement as El } from '../types';
import { bounds, fillRegion, localPoint } from '../drawing';
import { dragBounds, type Point } from '../utils/drawing';
import { drawBackground } from '../workspace/background';
import type { Rect, View } from '../workspace/settings';
import { toast } from './Toasts';
import {
  align,
  editable,
  erase,
  overlaps,
  selection,
  state,
  union,
  type Commit,
} from '../canvas/edit';
import { disposeImages, drawObjects, order, pick, screen, world, zoomAt } from '../canvas/render';
import {
  angle,
  baseElement,
  distance,
  handles,
  polar,
  snap,
  stretch,
  sweep,
  transform,
} from '../canvas/transform';

type Gesture =
  | { kind: 'pan'; start: Point; view: View }
  | { kind: 'box' | 'area' | 'text'; start: Point; end: Point }
  | { kind: 'erase'; points: Point[] }
  | { kind: 'draw'; start: Point; element: El }
  | { kind: 'timeline'; start: Point; item: El; preview: El; eventId: string }
  | { kind: 'move'; start: Point; items: El[]; preview: El[]; guides: { gx?: number; gy?: number } }
  | { kind: 'handle'; start: Point; item: El; handle: string; preview: El };
type Pattern = { el: El; step: number; hover?: Point; shift?: boolean };
interface Props {
  userId: string;
  commit: Commit;
  sendCursor: (x: number, y: number) => void;
  onPointerPosition: (p: Point) => void;
  onActivate?: (el: El) => void;
  onMenu: (p: Point) => void;
  selectingArea: boolean;
  onArea: (rect?: Rect) => void;
}
const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const compassPrompts = [
  'Укажите центр',
  'Укажите радиус',
  'Укажите начало дуги',
  'Укажите конец дуги',
];
export function Whiteboard({
  userId,
  commit,
  sendCursor,
  onPointerPosition,
  onMenu,
  onActivate,
  selectingArea,
  onArea,
}: Props) {
  const surface = useRef<HTMLCanvasElement>(null);
  const tool = useBoardStore((s) => s.tool),
    shape = useBoardStore((s) => s.options.shape);
  const [rotating, setRotating] = useState(false);
  const [hint, setHint] = useState('');
  const [text, setText] = useState<El | null>(null);
  const [textRange, setTextRange] = useState<TextRange>({ start: 0, end: 0 });
  const textArea = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<HTMLElement>(null);
  const beforeInput = useRef<TextRange>();
  const request = useBoardStore((s) => s.textRequest);
  useEffect(() => {
    if (!request) return;
    const target = state().elements.get(request);
    useBoardStore.setState({ textRequest: undefined });
    if (target && editable(target, userId) && !target.locked) {
      setTextRange({ start: 0, end: 0 });
      setText(target);
    }
  }, [request, userId]);
  useEffect(() => {
    if (!text) return;
    useBoardStore.setState({ editingText: true });
    return () => useBoardStore.setState({ editingText: false });
  }, [text?.id]);
  const gesture = useRef<Gesture | null>(null),
    pattern = useRef<Pattern | null>(null);
  const hover = useRef<Point | null>(null),
    fingers = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; view: View; center: Point } | null>(null);
  const activePointer = useRef<number>(),
    penPointer = useRef<number>();
  const suppress = useRef(false),
    space = useRef(false),
    hold = useRef<ReturnType<typeof setTimeout>>();
  const pointerStart = useRef<Point>(),
    lastTap = useRef<{ at: number; p: Point; id?: string }>(),
    lastCursor = useRef(0);
  const frame = useRef(0),
    cached = useRef<{ source: Map<string, El>; items: El[] }>();
  const items = () => {
    const source = state().elements;
    if (cached.current?.source !== source) cached.current = { source, items: order(source) };
    return cached.current.items;
  };
  function render() {
    frame.current = 0;
    const canvas = surface.current;
    if (!canvas) return;
    const { clientWidth: w, clientHeight: h } = canvas;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const width = Math.round(w * ratio),
      height = Math.round(h * ratio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d')!,
      s = state(),
      v = s.viewport,
      g = gesture.current;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawBackground(ctx, v, w, h, s.settings, { theme: s.personal.theme });
    let objects = items();
    const moving =
      g?.kind === 'move'
        ? g.preview
        : g?.kind === 'handle' || g?.kind === 'timeline'
          ? [g.preview]
          : [];
    if (moving.length) {
      const replacements = new Map(moving.map((e) => [e.id, e]));
      objects = objects.map((e) => replacements.get(e.id) ?? e);
    }
    if (
      objects.some(({ widget }) => {
        const now = Date.now();
        return (
          ((widget?.kind === 'dice' || widget?.kind === 'wheel') &&
            now - widget.rolledAt < (widget.kind === 'dice' ? diceDuration : wheelDuration)) ||
          (widget?.kind === 'flip' && now - (widget.flippedAt ?? 0) < 320)
        );
      })
    )
      refresh();
    if (text && text.text?.trim()) objects = [...objects.filter((e) => e.id !== text.id), text];
    drawObjects(ctx, objects, v, w, h, refresh);
    if (g?.kind === 'draw') drawObjects(ctx, [g.element], v, w, h, refresh);
    const staged = pattern.current;
    if (staged) {
      const el = previewPattern(staged);
      drawObjects(ctx, [el], v, w, h, refresh);
      if (el.type === 'compass') {
        const center = screen(el, v),
          a = screen(polar(el, el.radius ?? 0, el.startAngle ?? 0), v);
        ctx.strokeStyle = '#747a5b';
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(center.x, center.y);
        ctx.lineTo(a.x, a.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#504b43';
        ctx.font = '13px sans-serif';
        ctx.fillText(
          'r ' + Math.round(el.radius ?? 0) + ' · ' + Math.round(el.sweepAngle ?? 360) + '°',
          center.x + 10,
          center.y - 10
        );
      }
    }
    const selected = s.selectedIds.length
      ? objects.filter((e) => s.selectedIds.includes(e.id))
      : [];
    if (selected.length) {
      const box = union(selected.map(bounds)),
        p = screen(box, v);
      ctx.strokeStyle = '#677850';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(p.x - 2, p.y - 2, box.width * v.scale + 4, box.height * v.scale + 4);
      ctx.setLineDash([]);
      if (selected.every((e) => editable(e, userId)))
        for (const [name, point] of Object.entries(handles(selected, v.scale))) {
          const a = screen(point, v);
          ctx.beginPath();
          if (name === 'rotate') {
            ctx.fillStyle = '#fffdf8';
            ctx.arc(a.x, a.y, 11, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(a.x, a.y, 6, 0.15, Math.PI * 1.75);
            ctx.moveTo(a.x + 1, a.y - 4);
            ctx.lineTo(a.x + 5, a.y - 4);
            ctx.lineTo(a.x + 5, a.y - 8);
            ctx.stroke();
            continue;
          }
          if (name.startsWith('resize')) ctx.rect(a.x - 4, a.y - 4, 8, 8);
          else ctx.arc(a.x, a.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = '#fffdf8';
          ctx.fill();
          ctx.stroke();
        }
    }
    if (g && (g.kind === 'box' || g.kind === 'area' || g.kind === 'text')) {
      const b = dragBounds(screen(g.start, v), screen(g.end, v));
      ctx.fillStyle = '#7d8d6130';
      ctx.fillRect(b.x, b.y, b.width, b.height);
      ctx.strokeStyle = '#677850';
      ctx.strokeRect(b.x, b.y, b.width, b.height);
    }
    if (g?.kind === 'move') {
      ctx.strokeStyle = '#a75570';
      ctx.beginPath();
      if (g.guides.gx !== undefined) {
        const x = g.guides.gx * v.scale + v.x;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      if (g.guides.gy !== undefined) {
        const y = g.guides.gy * v.scale + v.y;
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
    }
    if (s.tool === 'eraser' && hover.current && !suppress.current) {
      if (g?.kind === 'erase' && g.points.length > 1) {
        ctx.beginPath();
        g.points.forEach((p, i) => {
          const a = screen(p, v);
          if (i === 0) ctx.moveTo(a.x, a.y);
          else ctx.lineTo(a.x, a.y);
        });
        ctx.strokeStyle = '#8c8d8050';
        ctx.lineWidth = s.strokeWidth * v.scale;
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(hover.current.x, hover.current.y, (s.strokeWidth * v.scale) / 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#171715';
      ctx.stroke();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (s.personal.cursors)
      for (const cursor of s.cursors.values()) {
        const p = screen(cursor, v);
        ctx.fillStyle = cursor.color;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + 5, p.y + 16);
        ctx.lineTo(p.x + 8, p.y + 9);
        ctx.lineTo(p.x + 15, p.y + 8);
        ctx.closePath();
        ctx.fill();
        if (s.personal.names) {
          ctx.font = '12px sans-serif';
          ctx.fillText(cursor.userName, p.x + 12, p.y + 24);
        }
      }
  }
  function refresh() {
    if (!frame.current) frame.current = requestAnimationFrame(render);
  }
  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    const observer = new ResizeObserver(refresh);
    observer.observe(canvas);
    const stop = useBoardStore.subscribe(refresh);
    const media = matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', refresh);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (activePointer.current !== undefined) return;
      const p = position(e),
        s = state();
      s.setViewport((v) => moveByWheel(v, p, e, canvas.clientHeight, s.personal.zoomSensitivity));
    };
    canvas.addEventListener('wheel', wheel, { passive: false });
    refresh();
    return () => {
      stop();
      observer.disconnect();
      media.removeEventListener('change', refresh);
      canvas.removeEventListener('wheel', wheel);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [text, userId]);
  useEffect(
    () => () => {
      clearTimeout(hold.current);
      disposeImages();
    },
    []
  );
  useEffect(() => {
    pattern.current = null;
    gesture.current = null;
    if (state().transforming || state().previewFiles)
      useBoardStore.setState({ transforming: false, previewFiles: undefined });
    setHint(
      tool === 'compass'
        ? compassPrompts[0]
        : tool === 'shape' && ['polyline', 'curve', 'curveArrow'].includes(shape)
          ? 'Укажите первую точку'
          : ''
    );
    refresh();
  }, [tool, shape]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (document.activeElement !== surface.current) return;
      if (e.code === 'Space') {
        e.preventDefault();
        space.current = true;
      }
      if (e.key === 'Escape') {
        if (selectingArea) onArea();
        gesture.current = null;
        pattern.current = null;
        state().setSelected(null);
        setHint(tool === 'compass' ? compassPrompts[0] : '');
        refresh();
      }
      if (e.key === 'Enter' && pattern.current) {
        e.preventDefault();
        finishPattern();
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        commit({ remove: selection().filter((item) => !item.locked) });
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') space.current = false;
    };
    const blur = () => {
      space.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  });
  const position = (e: { clientX: number; clientY: number }) => {
    const rect = surface.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  function previewPattern(p: Pattern) {
    const el = p.el,
      q = p.hover;
    if (!q) return el;
    if (el.type !== 'compass') return { ...el, points: [...el.points!, q.x - el.x, q.y - el.y] };
    return p.step === 1
      ? { ...el, radius: Math.max(1, distance(el, q)) }
      : p.step === 2
        ? { ...el, startAngle: angle(el, q, p.shift) }
        : { ...el, sweepAngle: sweep(el.startAngle ?? 0, angle(el, q, p.shift)) };
  }
  function finishPattern() {
    const el = pattern.current?.el;
    if (
      el &&
      ((el.type === 'compass' && pattern.current!.step >= 2) || (el.points?.length ?? 0) >= 4) &&
      commit({ add: [el] })
    ) {
      state().setTool('select');
      state().setSelected(el.id);
    }
    pattern.current = null;
    setHint('');
    refresh();
  }
  function stagePattern(p: Point, shift: boolean) {
    const s = state(),
      current = pattern.current;
    if (s.tool === 'compass') {
      if (!current) {
        pattern.current = {
          el: {
            ...baseElement(p, userId, 'compass'),
            radius: 1,
            startAngle: 0,
            sweepAngle: 360,
            showCenter: true,
          },
          step: 1,
        };
        setHint(compassPrompts[1]);
        return;
      }
      const el = { ...current.el };
      current.el = el;
      current.hover = undefined;
      if (current.step === 1) {
        el.radius = Math.max(1, distance(el, p));
        current.step = 2;
        setHint(compassPrompts[2] + ' или «Готово» для окружности');
      } else if (current.step === 2) {
        el.startAngle = angle(el, p, shift);
        current.step = 3;
        setHint(compassPrompts[3]);
      } else {
        el.sweepAngle = sweep(el.startAngle ?? 0, angle(el, p, shift));
        finishPattern();
      }
    } else if (!current) {
      pattern.current = {
        el: { ...baseElement(p, userId, 'polyline'), shape: s.options.shape, points: [0, 0] },
        step: 1,
      };
      setHint('Добавляйте точки · двойное нажатие или Enter — завершить');
    } else {
      const points = current.el.points!,
        last = { x: current.el.x + points.at(-2)!, y: current.el.y + points.at(-1)! };
      if (distance(last, p) > 0.5 / s.viewport.scale)
        current.el = { ...current.el, points: [...points, p.x - current.el.x, p.y - current.el.y] };
    }
  }
  function fill(p: Point) {
    const s = state(),
      top = pick(items(), p, 2 / s.viewport.scale, true);
    const change = (e: El) =>
      commit({
        update: [
          {
            ...e,
            fill: s.options.fillOpacity ? s.color : 'transparent',
            fillOpacity: s.options.fillOpacity,
          },
        ],
      });
    if (top?.type === 'region' && editable(top, userId) && !top.locked) {
      change(top);
      return;
    }
    const contours = items().filter((e) => e.type !== 'region');
    if (
      top &&
      editable(top, userId) &&
      !top.locked &&
      (s.options.fillOpacity === 0 ||
        !contours.some((e) => e.id !== top.id && overlaps(bounds(e), bounds(top))))
    ) {
      change(top);
      return;
    }
    const region = fillRegion(contours, p, s.options.tolerance);
    if (region && s.options.fillOpacity)
      commit({
        add: [
          {
            ...baseElement(region, userId, 'region'),
            ...region,
            fill: s.color,
            strokeWidth: 0,
            zIndex: 10,
          },
        ],
      });
    else if (!region) toast.info('Контур открыт или слишком велик для заливки');
  }
  function choose(el: El | undefined, extend: boolean) {
    const s = state();
    if (!el) {
      s.setSelected(null);
      return;
    }
    const group = el.groupId
      ? items()
          .filter((e) => e.groupId === el.groupId)
          .map((e) => e.id)
      : [el.id];
    if (extend) {
      const selected = new Set(s.selectedIds);
      for (const id of group) {
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
      }
      s.setSelectedIds([...selected]);
    } else if (!s.selectedIds.includes(el.id)) s.setSelectedIds(group);
  }
  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const at = position(e),
      s = state(),
      from = world(at, s.viewport),
      p = snap(from, e.altKey);
    if (e.pointerType === 'touch' && penPointer.current !== undefined) return;
    if (e.pointerType === 'pen') {
      penPointer.current = e.pointerId;
      fingers.current.clear();
      pinch.current = null;
      suppress.current = false;
    }
    onPointerPosition(at);
    hover.current = at;
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, at);
      if (fingers.current.size >= 2) {
        const [a, b] = fingers.current.values();
        pinch.current = { center: middle(a, b), distance: distance(a, b) || 1, view: s.viewport };
        suppress.current = true;
        gesture.current = null;
        clearTimeout(hold.current);
        refresh();
        return;
      }
    }
    if (suppress.current || e.button === 2) return;
    activePointer.current = e.pointerId;
    pointerStart.current = at;
    if (e.pointerType === 'touch' && !selectingArea)
      hold.current = setTimeout(() => {
        const el = pick(items(), from, 5 / s.viewport.scale);
        if (!el) return;
        gesture.current = null;
        choose(el, false);
        onMenu(at);
        suppress.current = true;
        refresh();
      }, 550);
    if (s.role === 'viewer' || s.role === 'commenter') {
      const hit = pick(items(), from, 5 / s.viewport.scale);
      if (hit && s.tool === 'select') {
        choose(hit, false);
        refresh();
        return;
      }
      gesture.current = { kind: 'pan', start: at, view: s.viewport };
      refresh();
      return;
    }
    if (selectingArea && !space.current && e.button === 0)
      gesture.current = { kind: 'area', start: from, end: from };
    else if (s.tool === 'hand' || space.current || e.button === 1)
      gesture.current = { kind: 'pan', start: at, view: s.viewport };
    else if (s.tool === 'select') {
      const picked = selection(),
        h = Object.entries(handles(picked, s.viewport.scale)).find(
          ([name, point]) =>
            distance(from, point) < (name === 'rotate' ? 18 : 11) / s.viewport.scale,
        );
      if (h && editable(picked[0], userId))
        gesture.current = {
          kind: 'handle',
          start: from,
          item: picked[0],
          preview: picked[0],
          handle: h[0],
        };
      else {
        const el = pick(items(), from, 6 / s.viewport.scale);
        choose(el, e.shiftKey);
        if (el?.widget?.kind === 'timeline' && !el.locked && editable(el, userId) && !e.shiftKey) {
          const q = localPoint(el, from),
            scale = timelineScale(el.widget.events, el.width ?? 560);
          const event = scale.dated[Math.floor((q.y - 68) / 24)];
          if (event && q.x >= scale.x(event.start) - 4 && q.y < 68 + scale.dated.length * 24) {
            gesture.current = {
              kind: 'timeline',
              start: from,
              item: el,
              preview: el,
              eventId: event.id,
            };
            refresh();
            return;
          }
        }
        const selected = contents(s.elements, s.selectedIds).filter(
          (item) => editable(item, userId) && (!item.locked || !s.selectedIds.includes(item.id))
        );
        if (el && selected.length)
          gesture.current = {
            kind: 'move',
            start: from,
            items: selected,
            preview: selected,
            guides: {},
          };
        if (!el) gesture.current = { kind: 'box', start: from, end: from };
      }
    } else if (s.tool === 'frame') {
      const f = formats[s.frameFormat];
      const element = {
        ...baseElement(p, userId, 'widget'),
        width: f.width,
        height: f.height,
        fill: '#fffdfb',
        zIndex: 10,
        widget: {
          kind: 'frame' as const,
          format: s.frameFormat,
          title:
            'Фрейм ' +
            ([...s.elements.values()].filter((item) => item.widget?.kind === 'frame').length + 1),
          hidden: false,
        },
      };
      gesture.current = { kind: 'draw', start: p, element };
    } else if (s.tool === 'eraser') gesture.current = { kind: 'erase', points: [from] };
    else if (s.tool === 'text') gesture.current = { kind: 'text', start: p, end: p };
    else if (
      s.tool === 'bucket' ||
      s.tool === 'compass' ||
      s.tool === 'polyline' ||
      (s.tool === 'shape' && ['polyline', 'curve', 'curveArrow'].includes(s.options.shape))
    )
      gesture.current = null;
    else if (s.tool === 'pen') {
      const o = s.options;
      const element = {
        ...baseElement(from, userId, 'pen'),
        points: [0, 0],
        pressures: [e.pressure || 0.5],
        brush: o.brush,
        pressureSensitivity: o.pressureSensitivity,
        smoothing: Math.min(1, (o.smoothing * s.personal.smoothing) / 0.55),
        lineCap: o.lineCap,
      };
      gesture.current = { kind: 'draw', start: from, element };
    } else {
      const k = s.tool === 'shape' ? s.options.shape : s.tool;
      const type = k === 'lineArrow' ? 'arrow' : k === 'line' || k === 'wavy' ? 'line' : 'shape';
      const element = {
        ...baseElement(p, userId, type),
        shape: k,
        width: 0,
        height: 0,
        sides: s.options.sides,
        hiddenEdges: s.options.hiddenEdges,
        lineStyle: k === 'wavy' ? ('wavy' as const) : s.lineStyle,
      };
      gesture.current = { kind: 'draw', start: p, element };
    }
    refresh();
  }
  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const at = position(e),
      s = state();
    hover.current = at;
    onPointerPosition(at);
    if (pointerStart.current && distance(pointerStart.current, at) > 8) clearTimeout(hold.current);
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, at);
    if (pinch.current && fingers.current.size >= 2) {
      const [a, b] = fingers.current.values(),
        original = pinch.current;
      s.setViewport(
        zoomAt(
          original.view,
          middle(a, b),
          Math.max(0.1, (original.view.scale * distance(a, b)) / original.distance),
          world(original.center, original.view)
        )
      );
      return;
    }
    if (suppress.current) return;
    if (activePointer.current !== undefined && activePointer.current !== e.pointerId) return;
    const p = world(at, s.viewport),
      g = gesture.current;
    const rotatingHere =
      s.tool === 'select' &&
      Object.entries(handles(selection(), s.viewport.scale)).some(
        ([name, point]) => name === 'rotate' && distance(p, point) < 14 / s.viewport.scale
      );
    setRotating(rotatingHere);
    if (performance.now() - lastCursor.current > 80) {
      lastCursor.current = performance.now();
      sendCursor(p.x, p.y);
    }
    if (pattern.current) {
      pattern.current.hover = p;
      pattern.current.shift = e.shiftKey;
    }
    if (
      (g?.kind === 'move' || g?.kind === 'handle' || g?.kind === 'timeline') &&
      distance(g.start, p) > 2 / s.viewport.scale &&
      !s.transforming
    )
      useBoardStore.setState({ transforming: true });
    if (g?.kind === 'pan')
      s.setViewport({ ...g.view, x: g.view.x + at.x - g.start.x, y: g.view.y + at.y - g.start.y });
    if (g?.kind === 'move' && distance(g.start, p) > 2 / s.viewport.scale)
      Object.assign(g, align(g.items, p.x - g.start.x, p.y - g.start.y, e.altKey));
    if (g?.kind === 'timeline' && g.item.widget?.kind === 'timeline') {
      const widget = g.item.widget,
        scale = timelineScale(widget.events, g.item.width ?? 560);
      const dx = localPoint(g.item, p).x - localPoint(g.item, g.start).x;
      const shift = Math.round((dx * (scale.end - scale.start)) / (scale.span * day)) * day;
      const moveDate = (date: string) => {
        const t = Date.parse(date) + shift;
        return Number.isFinite(t) && t >= Date.UTC(1000, 0, 1) && t <= Date.UTC(9999, 11, 31)
          ? new Date(t).toISOString().slice(0, 10)
          : date;
      };
      g.preview = shift
        ? {
            ...g.item,
            widget: {
              ...widget,
              events: widget.events.map((event) =>
                event.id === g.eventId
                  ? { ...event, start: moveDate(event.start), end: moveDate(event.end) }
                  : event
              ),
            },
          }
        : g.item;
    }
    if (g?.kind === 'handle') g.preview = transform(g.item, g.handle, p, g.start, e.shiftKey);
    if (g?.kind === 'move' || g?.kind === 'handle') {
      const preview = (g.kind === 'move' ? g.preview : [g.preview]).filter(
        (item) => item.widget?.kind === 'file',
      );
      if (preview.length)
        useBoardStore.setState({ previewFiles: new Map(preview.map((item) => [item.id, item])) });
    }
    if (g?.kind === 'box' || g?.kind === 'area' || g?.kind === 'text') g.end = p;
    if (
      g?.kind === 'erase' &&
      distance(g.points.at(-1)!, p) > 1 / s.viewport.scale &&
      g.points.length < 16000
    )
      g.points.push(p);
    if (g?.kind === 'draw') {
      const el = g.element;
      if (el.type === 'pen') {
        const points = el.points!,
          pressures = el.pressures!;
        const native = e.nativeEvent,
          events = native.getCoalescedEvents?.() || [];
        for (const sample of events.length ? events : [native]) {
          const q = world(position(sample), s.viewport),
            x = q.x - el.x,
            y = q.y - el.y;
          if (
            points.length < 24000 &&
            Math.hypot(x - points.at(-2)!, y - points.at(-1)!) > 0.65 / s.viewport.scale
          ) {
            points.push(x, y);
            pressures.push(sample.pressure || 0.5);
          }
        }
        g.element = { ...el };
      } else if (el.widget?.kind !== 'frame' || el.widget.format === 'free')
        g.element = stretch(el, snap(p, e.altKey), g.start, e.shiftKey);
    }
    refresh();
  }
  function onUp(e: React.PointerEvent<HTMLCanvasElement>, cancel = false) {
    if (e.pointerType === 'touch' && penPointer.current !== undefined) return;
    if (penPointer.current === e.pointerId) penPointer.current = undefined;
    clearTimeout(hold.current);
    if (state().transforming || state().previewFiles)
      useBoardStore.setState({ transforming: false, previewFiles: undefined });
    fingers.current.delete(e.pointerId);
    if (suppress.current) {
      if (!fingers.current.size) {
        suppress.current = false;
        pinch.current = null;
        activePointer.current = undefined;
      }
      refresh();
      return;
    }
    if (activePointer.current !== e.pointerId) return;
    activePointer.current = undefined;
    const at = position(e),
      s = state(),
      p = world(at, s.viewport),
      g = gesture.current;
    gesture.current = null;
    if (cancel || e.button === 2 || g?.kind === 'pan') {
      refresh();
      return;
    }
    if (g?.kind === 'box')
      s.setSelectedIds(
        items()
          .filter(
            (el) =>
              distance(g.start, g.end) > 3 / s.viewport.scale &&
              overlaps(bounds(el), dragBounds(g.start, g.end))
          )
          .map((el) => el.id)
      );
    if (g?.kind === 'area') {
      const box = dragBounds(g.start, g.end);
      onArea(box.width > 1 && box.height > 1 ? box : undefined);
    }
    if (g?.kind === 'erase') {
      if (distance(g.points.at(-1)!, p) > 0) g.points.push(p);
      commit(erase(g.points, userId));
    }
    if (
      g?.kind === 'move' &&
      distance(g.start, p) < 3 / s.viewport.scale &&
      g.items.length === 1 &&
      g.items[0].widget?.kind === 'dice'
    ) {
      getSocket().emit('roll-widget', g.items[0].id);
    }
    if (
      g?.kind === 'move' &&
      distance(g.start, p) < 3 / s.viewport.scale &&
      g.items.length === 1 &&
      g.items[0].widget?.kind === 'flip'
    ) {
      const el = g.items[0];
      const widget = el.widget!;
      if (widget.kind === 'flip')
        commit({
          update: [
            { ...el, widget: { ...widget, flipped: !widget.flipped, flippedAt: Date.now() } },
          ],
        });
    }
    if (g?.kind === 'timeline' && g.preview !== g.item) {
      const current = s.elements.get(g.item.id);
      if (current?.widget === g.item.widget)
        commit({ update: [{ ...current!, widget: g.preview.widget }] });
    }
    if (g?.kind === 'move') {
      commit({
        update: g.preview.flatMap((moved, i) => {
          const current = s.elements.get(moved.id),
            original = g.items[i];
          return current && !current.locked
            ? [
                {
                  ...current,
                  x: current.x + moved.x - original.x,
                  y: current.y + moved.y - original.y,
                },
              ]
            : [];
        }),
      });
    }
    if (g?.kind === 'handle') {
      const el = g.preview;
      if (el.widget?.kind === 'connector' && (g.handle === 'start' || g.handle === 'end')) {
        const target = pick(
          items().filter((item) => item.id !== el.id && item.widget?.kind !== 'connector'),
          p,
          10 / s.viewport.scale
        );
        commit({ update: [{ ...el, widget: { ...el.widget, [g.handle]: target?.id } }] });
      } else commit({ update: [el] });
    }
    if (g?.kind === 'draw') {
      const el =
        g.element.type !== 'pen' &&
        (g.element.widget?.kind !== 'frame' || g.element.widget.format === 'free')
          ? stretch(g.element, snap(p, e.altKey), g.start, e.shiftKey)
          : g.element;
      if (el.type === 'pen' && el.points?.length === 2) {
        el.points.push(0.01, 0);
        el.pressures!.push(el.pressures![0]);
      }
      if (
        el.type === 'pen' ||
        ((el.type === 'line' || el.type === 'arrow') && (el.points?.length ?? 0) >= 4) ||
        ((el.width ?? 0) > 1 && (el.height ?? 0) > 1)
      )
        if (commit({ add: [el] }) && el.widget?.kind === 'frame') {
          s.setTool('select');
          s.setSelected(el.id);
        }
    }
    if (g?.kind === 'text') {
      const b = dragBounds(g.start, g.end);
      setTextRange({ start: 0, end: 0 });
      setText({
        ...baseElement(b, userId, 'text'),
        ...b,
        strokeWidth: 0,
        text: '',
        width: Math.max(120, b.width),
        height: Math.max(32, b.height),
        fontSize: s.fontSize,
        fontFamily: s.fontFamily,
      });
    }
    if (!g && (s.role === 'owner' || s.role === 'editor') && s.tool === 'bucket') fill(p);
    if (
      !g &&
      (s.role === 'owner' || s.role === 'editor') &&
      (s.tool === 'compass' ||
        s.tool === 'polyline' ||
        (s.tool === 'shape' && ['polyline', 'curve', 'curveArrow'].includes(s.options.shape)))
    )
      stagePattern(snap(p, e.altKey), e.shiftKey);
    if (
      s.tool === 'select' ||
      (s.tool === 'shape' && ['polyline', 'curve', 'curveArrow'].includes(s.options.shape))
    ) {
      const prev = lastTap.current,
        el = s.tool === 'select' ? pick(items(), p, 4 / s.viewport.scale) : undefined;
      const now = performance.now();
      if (prev && now - prev.at < 340 && distance(prev.p, at) < 16 && prev.id === el?.id) {
        if (pattern.current) finishPattern();
        else if (el?.widget) onActivate?.(el);
        else if (
          el &&
          (el.type === 'text' || el.type === 'sticky') &&
          editable(el, userId) &&
          !el.locked
        ) {
          setTextRange({ start: 0, end: 0 });
          setText(el);
        }
        lastTap.current = undefined;
      } else lastTap.current = { at: now, p: at, id: el?.id };
    }
    refresh();
  }
  function finishText() {
    if (!text) return;
    if (
      text.text?.trim() &&
      commit(state().elements.has(text.id) ? { update: [text] } : { add: [text] })
    ) {
      state().setTool('select');
      state().setSelected(text.id);
    }
    setText(null);
    surface.current?.focus({ preventScroll: true });
  }
  const view = useBoardStore((s) => s.viewport);
  const textPoint = text && screen(text, view);
  useEffect(() => {
    if (!text) return;
    const close = (event: PointerEvent) => {
      if (!editor.current?.contains(event.target as Node)) finishText();
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [text]);
  const readRange = (area: HTMLTextAreaElement) => ({
    start: area.selectionStart,
    end: area.selectionEnd,
  });
  return (
    <>
      <canvas
        className="board-surface"
        aria-label="Холст доски"
        title={rotating ? 'Повернуть' : undefined}
        data-board-surface
        tabIndex={0}
        ref={surface}
        style={{
          cursor: selectingArea
            ? 'crosshair'
            : tool === 'eraser'
              ? 'none'
              : tool === 'hand'
                ? 'grab'
                : tool === 'select'
                  ? 'default'
                  : 'crosshair',
        }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={(e) => onUp(e)}
        onPointerCancel={(e) => onUp(e, true)}
        onLostPointerCapture={(e) => {
          if (fingers.current.has(e.pointerId) || activePointer.current === e.pointerId)
            onUp(e, true);
        }}
        onPointerLeave={() => {
          hover.current = null;
          refresh();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const p = position(e),
            s = state();
          choose(pick(items(), world(p, s.viewport), 6 / s.viewport.scale), false);
          onMenu(p);
        }}
      />
      {(hint || selectingArea) && (
        <div className="canvas-hint">
          {selectingArea ? 'Выделите прямоугольник для экспорта' : hint}
          {pattern.current && (
            <button className="btn-secondary" onClick={finishPattern}>
              Готово
            </button>
          )}
          <button
            className="btn-secondary"
            onClick={() => {
              if (selectingArea) onArea();
              pattern.current = null;
              setHint('');
              refresh();
            }}
          >
            Отмена
          </button>
        </div>
      )}
      {text && textPoint && (
        <section
          ref={editor}
          className="inline-text-editor"
          style={{
            left: Math.max(8, Math.min(innerWidth - 440, textPoint.x)),
            top: Math.max(
              55,
              Math.min(innerHeight - 184, textPoint.y + bounds(text).height * view.scale + 12),
            ),
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') {
              event.preventDefault();
              setText(null);
            }
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              finishText();
            }
          }}
        >
          <TextControls el={text} range={textRange} onChange={(next) => setText(next)} />
          <textarea
            ref={textArea}
            key={text.id}
            autoFocus
            aria-label="Текст на доске"
            value={text.text ?? ''}
            maxLength={20000}
            onSelect={(event) => setTextRange(readRange(event.currentTarget))}
            onKeyDown={(event) => {
              beforeInput.current = readRange(event.currentTarget);
            }}
            onBeforeInput={(event) => {
              beforeInput.current = readRange(event.currentTarget);
            }}
            onChange={(event) => {
              setText(replaceText(text, event.target.value, beforeInput.current));
              beforeInput.current = undefined;
              setTextRange(readRange(event.currentTarget));
            }}
          />
          <div className="widget-row">
            <button type="button" onClick={() => setText(null)}>
              Отмена
            </button>
            <button type="button" className="btn-primary" onClick={finishText}>
              Сохранить текст
            </button>
          </div>
        </section>
      )}
    </>
  );
}
