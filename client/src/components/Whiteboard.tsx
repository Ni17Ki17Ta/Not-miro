import { exportBoardPNG } from '../utils/export';
import { toast } from './Toasts';
import { useRef, useState, useEffect, useMemo } from 'react';
import { Stage, Layer, Line, Rect, Ellipse, Text, Group, Image as KonvaImage, Transformer } from 'react-konva';
import type Konva from 'konva';
import { useBoardStore } from '../store/board';
import type { BoardElement, ElementType, Operation } from '../types';
import { dragBounds, elementBounds, elementOrigin, elementSize, getWavyPoints, smoothStroke, translateElement, type Point } from '../utils/drawing';
import { isEditableTarget } from '../utils/dom';

interface WhiteboardProps {
  sendOperation: (op: Operation) => void;
  sendCursor: (x: number, y: number) => void;
  userId: string;
  userName: string;
  onPointerPosition?: (position: Point) => void;
}

function StrokeShape({ el, commonProps }: { el: BoardElement; commonProps: any }) {
  const points = useMemo(() => {
    const base = el.type === 'pen' ? smoothStroke(el.points || []) : el.points || [];
    return el.lineStyle === 'wavy' && el.type !== 'polyline' ? getWavyPoints(base) : base;
  }, [el.points, el.type, el.lineStyle]);
  return <Line {...commonProps} points={points} stroke={el.color} strokeWidth={el.strokeWidth}
    lineCap="round" lineJoin="round" tension={0}
    dash={el.lineStyle === 'dashed' ? [10, 6] : el.lineStyle === 'dotted' ? [2, 6] : undefined} />;
}

function KonvaImageElement({ el, commonProps }: { el: BoardElement; commonProps: any }) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!el.imageUrl) return;
    const img = new window.Image();
    img.src = el.imageUrl;
    img.onload = () => setImage(img);
  }, [el.imageUrl]);
  if (!image) return null;
  return <KonvaImage {...commonProps} image={image} width={el.width} height={el.height} />;
}

// Треугольник
function TriangleShape({ el, commonProps }: { el: BoardElement; commonProps: any }) {
  const w = el.width || 0;
  const h = el.height || 0;
  return (
    <Line
      {...commonProps}
      points={[w / 2, 0, w, h, 0, h]}
      closed
      stroke={el.color}
      strokeWidth={el.strokeWidth}
      fill={el.fill || 'transparent'}
      dash={el.lineStyle === 'dashed' ? [10, 6] : el.lineStyle === 'dotted' ? [2, 6] : undefined}
    />
  );
}

// Ромб
function DiamondShape({ el, commonProps }: { el: BoardElement; commonProps: any }) {
  const w = el.width || 0;
  const h = el.height || 0;
  return (
    <Line
      {...commonProps}
      points={[w / 2, 0, w, h / 2, w / 2, h, 0, h / 2]}
      closed
      stroke={el.color}
      strokeWidth={el.strokeWidth}
      fill={el.fill || 'transparent'}
      dash={el.lineStyle === 'dashed' ? [10, 6] : el.lineStyle === 'dotted' ? [2, 6] : undefined}
    />
  );
}

// Звезда (5 лучей)
function StarShape({ el, commonProps }: { el: BoardElement; commonProps: any }) {
  const w = el.width || 0;
  const h = el.height || 0;
  const cx = w / 2;
  const cy = h / 2;
  const outerR = Math.min(w, h) / 2;
  const innerR = outerR / 2.5;
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(cx + r * Math.cos(angle), cy + r * Math.sin(angle));
  }
  return (
    <Line
      {...commonProps}
      points={pts}
      closed
      stroke={el.color}
      strokeWidth={el.strokeWidth}
      fill={el.fill || 'transparent'}
      dash={el.lineStyle === 'dashed' ? [10, 6] : el.lineStyle === 'dotted' ? [2, 6] : undefined}
    />
  );
}

export function Whiteboard({ sendOperation, sendCursor, userId, onPointerPosition }: WhiteboardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<Konva.Group>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [isDrawing, setIsDrawing] = useState(false);
  const [draftElement, setDraftElement] = useState<BoardElement | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const lastPanPos = useRef<{ x: number; y: number } | null>(null);
  const drawStart = useRef<Point | null>(null);
  const polyline = useRef<BoardElement | null>(null);
  const [polylinePointer, setPolylinePointer] = useState<Point | null>(null);
  const groupDrag = useRef<{ anchor: string; origin: Point; elements: BoardElement[]; nodes: Map<string, Konva.Node> } | null>(null);

  // Групповое выделение
  const [selectionBox, setSelectionBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const selectionStart = useRef<{ x: number; y: number } | null>(null);

  const [textInput, setTextInput] = useState<{ x: number; y: number; width: number; height: number; text: string } | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);

  const elementsMap = useBoardStore((s) => s.elements);
  const tool = useBoardStore((s) => s.tool);
  const color = useBoardStore((s) => s.color);
  const fillColor = useBoardStore((s) => s.fillColor);
  const strokeWidth = useBoardStore((s) => s.strokeWidth);
  const lineStyle = useBoardStore((s) => s.lineStyle);
  const fontSize = useBoardStore((s) => s.fontSize);
  const fontFamily = useBoardStore((s) => s.fontFamily);
  const selectedId = useBoardStore((s) => s.selectedId);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const setSelected = useBoardStore((s) => s.setSelected);
  const setSelectedIds = useBoardStore((s) => s.setSelectedIds);
  const addElement = useBoardStore((s) => s.addElement);
  const updateElement = useBoardStore((s) => s.updateElement);
  const removeElement = useBoardStore((s) => s.removeElement);
  const pushHistory = useBoardStore((s) => s.pushHistory);
  const cursors = useBoardStore((s) => s.cursors);
  const background = useBoardStore((s) => s.background);
  const viewport = useBoardStore((s) => s.viewport);
  const setViewport = useBoardStore((s) => s.setViewport);
  const isOwner = useBoardStore((s) => s.isOwner);

  // zIndex: 1 — сверху, 10 — снизу.
  // При равных zIndex новее сверху (по updatedAt по убыванию).
  // Konva рисует по порядку — значит, первыми идут те, кто "снизу".
  const elements = Array.from(elementsMap.values()).sort((a, b) => {
    const za = a.zIndex ?? 5;
    const zb = b.zIndex ?? 5;
    if (za !== zb) return zb - za; // 10 первым (снизу), 1 последним (сверху)
    return a.updatedAt - b.updatedAt; // старые первыми (снизу), новые последними (сверху)
  });

  useEffect(() => {
    const update = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    window.addEventListener('resize', update);
    const obs = new ResizeObserver(update);
    if (containerRef.current) obs.observe(containerRef.current);
    return () => { window.removeEventListener('resize', update); obs.disconnect(); };
  }, []);

  useEffect(() => {
    if (textInput && textInputRef.current) setTimeout(() => textInputRef.current?.focus(), 50);
  }, [textInput]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (polyline.current && e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        polyline.current = null;
        setDraftElement(null);
        setPolylinePointer(null);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length > 0 && !textInput) {
        const target = e.target as HTMLElement;
        if (isEditableTarget(target)) return;
        const removed: BoardElement[] = [];
        for (const sid of selectedIds) {
          const el = elementsMap.get(sid);
          if (!el || (!isOwner && el.createdBy !== userId)) continue;
          removeElement(sid);
          removed.push(el);
          sendOperation({ type: 'remove', elementId: sid, createdBy: userId });
        }
        if (removed.length) pushHistory({ type: 'remove', element: removed[0], elements: removed });
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedIds, elementsMap, userId, isOwner, removeElement, pushHistory, sendOperation, setSelected, textInput]);

  useEffect(() => {
    polyline.current = null;
    setDraftElement(null);
    setPolylinePointer(null);
    setIsDrawing(false);
    drawStart.current = null;
  }, [tool]);

  useEffect(() => {
    if (trRef.current && stageRef.current && selectedId && selectedIds.length === 1 && tool === 'select') {
      const node = stageRef.current.findOne('#' + selectedId);
      if (node) { trRef.current.nodes([node]); trRef.current.getLayer()?.batchDraw(); }
      else trRef.current.nodes([]);
    } else if (trRef.current) trRef.current.nodes([]);
  }, [selectedId, elements, tool]);

  const getPointerPosFromEvent = (evt: MouseEvent | TouchEvent): { x: number; y: number } | null => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    let clientX = 0, clientY = 0;
    if ('touches' in evt && evt.touches.length > 0) {
      clientX = evt.touches[0].clientX; clientY = evt.touches[0].clientY;
    } else if ('changedTouches' in evt && evt.changedTouches.length > 0) {
      clientX = evt.changedTouches[0].clientX; clientY = evt.changedTouches[0].clientY;
    } else if ('clientX' in evt) {
      clientX = (evt as MouseEvent).clientX; clientY = (evt as MouseEvent).clientY;
    } else { return null; }
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    onPointerPosition?.({ x: localX, y: localY });
    return {
      x: (localX - viewport.x) / viewport.scale,
      y: (localY - viewport.y) / viewport.scale,
    };
  };

  const finishPolyline = () => {
    const element = polyline.current;
    if (element && (element.points?.length ?? 0) >= 4) {
      addElement(element);
      pushHistory({ type: 'add', element });
      sendOperation({ type: 'add', element });
    }
    polyline.current = null;
    setDraftElement(null);
    setPolylinePointer(null);
  };

  const handleMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.evt.button === 2) return;
    if (tool === 'hand' || e.evt.button === 1 || e.evt.getModifierState?.(' ')) {
      setIsPanning(true);
      lastPanPos.current = { x: e.evt.clientX, y: e.evt.clientY };
      return;
    }

    if (tool === 'select') {
      // Клик на пустом месте — начинаем групповое выделение
      if (e.target === e.target.getStage()) {
        setSelected(null);
        const pos = getPointerPosFromEvent(e.evt as any);
        if (pos) {
          selectionStart.current = pos;
          setSelectionBox({ x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y });
        }
      }
      return;
    }

    const pos = getPointerPosFromEvent(e.evt as any);
    if (!pos) return;

    if (tool === 'image') return;
    if (tool === 'polyline') {
      // The first click of a double click adds the final vertex; the second only finishes.
      if (e.evt.detail >= 2 && polyline.current) { finishPolyline(); return; }
      const current = polyline.current;
      const points = current?.points || [];
      if (points.length && Math.hypot(pos.x - points[points.length - 2], pos.y - points[points.length - 1]) < 0.5) return;
      const next: BoardElement = current
        ? { ...current, points: [...points, pos.x, pos.y] }
        : { id: `${userId}-${crypto.randomUUID()}`, type: 'polyline', x: 0, y: 0,
          points: [pos.x, pos.y], color, fill: fillColor, strokeWidth, lineStyle, zIndex: 5,
          createdBy: userId, version: 1, updatedAt: Date.now() };
      polyline.current = next;
      setDraftElement(next);
      setPolylinePointer(pos);
      return;
    }

    if (tool === 'eraser') { setIsDrawing(true); return; }
    setIsDrawing(true);
    drawStart.current = pos;

    const id = `${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const isPolyline = tool === 'pen' || tool === 'line';

    const base: BoardElement = {
      id, type: tool as ElementType,
      x: isPolyline ? 0 : pos.x,
      y: isPolyline ? 0 : pos.y,
      color, fill: fillColor, strokeWidth, lineStyle, fontSize, fontFamily,
      zIndex: 5,
      createdBy: userId, version: 1, updatedAt: Date.now(),
    };

    if (tool === 'pen' || tool === 'line') {
      base.points = [pos.x, pos.y];
    }
    if (['rect', 'ellipse', 'triangle', 'star', 'diamond', 'text'].includes(tool)) {
      base.width = 0; base.height = 0;
    }
    setDraftElement(base);
  };

  const handleMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const pos = getPointerPosFromEvent(e.evt as any);
    if (isPanning && lastPanPos.current) {
      const dx = e.evt.clientX - lastPanPos.current.x;
      const dy = e.evt.clientY - lastPanPos.current.y;
      lastPanPos.current = { x: e.evt.clientX, y: e.evt.clientY };
      setViewport((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
      return;
    }

    if (pos) sendCursor(pos.x, pos.y);

    if (tool === 'polyline' && polyline.current && pos) {
      setPolylinePointer(pos);
      return;
    }

    // Групповое выделение
    if (tool === 'select' && selectionStart.current && pos) {
      setSelectionBox({
        x1: selectionStart.current.x, y1: selectionStart.current.y,
        x2: pos.x, y2: pos.y,
      });
      return;
    }

    if (!isDrawing) return;

    if (tool === 'eraser') {
      const stage = stageRef.current;
      if (stage) {
        const pointer = stage.getPointerPosition();
        if (pointer) {
          const shape = stage.getIntersection(pointer);
          if (shape && shape.id()) {
            const idToRemove = shape.id();
            const el = elementsMap.get(idToRemove);
            if (el && el.createdBy === userId) {
              removeElement(idToRemove);
              pushHistory({ type: 'remove', element: el });
              sendOperation({ type: 'remove', elementId: idToRemove, createdBy: userId });
            }
          }
        }
      }
      return;
    }

    if (!draftElement || !pos) return;

    const updated = { ...draftElement };
    if (tool === 'pen') {
      const points = draftElement.points || [];
      if (points.length && Math.hypot(pos.x - points[points.length - 2], pos.y - points[points.length - 1]) < 0.6 / viewport.scale) return;
      updated.points = [...(draftElement.points || []), pos.x, pos.y];
    } else if (tool === 'line') {
      const pts = draftElement.points || [0, 0];
      updated.points = [pts[0], pts[1], pos.x, pos.y];
    } else if (tool === 'rect' || tool === 'text' || tool === 'triangle' || tool === 'star' || tool === 'diamond') {
      updated.width = pos.x - draftElement.x;
      updated.height = pos.y - draftElement.y;
    } else if (tool === 'ellipse') {
      Object.assign(updated, dragBounds(drawStart.current!, pos, e.evt.shiftKey));
      updated.radius = undefined;
    }
    setDraftElement(updated);
  };

  const handleMouseUp = () => {
    if (tool === 'polyline') return;
    // Завершение группового выделения
    if (selectionStart.current && selectionBox) {
      const { x1, y1, x2, y2 } = selectionBox;
      const minX = Math.min(x1, x2);
      const maxX = Math.max(x1, x2);
      const minY = Math.min(y1, y2);
      const maxY = Math.max(y1, y2);
      if (Math.abs(maxX - minX) > 5 || Math.abs(maxY - minY) > 5) {
        const ids: string[] = [];
        for (const el of elements) {
          if (!isOwner && el.createdBy !== userId) continue;
          const { x: ex, y: ey, width: ew, height: eh } = elementBounds(el);
          if (ex + ew >= minX && ex <= maxX && ey + eh >= minY && ey <= maxY) {
            ids.push(el.id);
          }
        }
        setSelectedIds(ids);
      }
      selectionStart.current = null;
      setSelectionBox(null);
      return;
    }

    if (isPanning) {
      setIsPanning(false);
      lastPanPos.current = null;
      return;
    }
    if (!isDrawing || !draftElement) { setIsDrawing(false); return; }

    let shouldSave = true;
    if (draftElement.type === 'pen' && (draftElement.points?.length ?? 0) < 4) shouldSave = false;
    if (['rect', 'ellipse', 'triangle', 'star', 'diamond'].includes(draftElement.type)) {
      const w = Math.abs(draftElement.width || draftElement.radius || 0);
      const h = Math.abs(draftElement.height || draftElement.radius || 0);
      if (w < 5 && h < 5) shouldSave = false;
    }
    if (draftElement.type === 'text') {
      let w = Math.abs(draftElement.width || 0), h = Math.abs(draftElement.height || 0);
      if (w < 20 || h < 20) { w = 200; h = 40; }
      setTextInput({ x: draftElement.x, y: draftElement.y, width: w, height: h, text: '' });
      setDraftElement(null); setIsDrawing(false); return;
    }
    if (shouldSave) {
      addElement(draftElement);
      pushHistory({ type: 'add', element: draftElement });
      sendOperation({ type: 'add', element: draftElement });
    }
    setDraftElement(null); setIsDrawing(false);
  };

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const localX = e.evt.clientX - rect.left;
    const localY = e.evt.clientY - rect.top;

    setViewport((prev) => {
      const oldScale = prev.scale;
      const newScale = e.evt.deltaY < 0 ? oldScale * 1.1 : oldScale / 1.1;
      const clamped = Math.max(0.2, Math.min(4, newScale));
      const mousePointTo = {
        x: (localX - prev.x) / oldScale,
        y: (localY - prev.y) / oldScale,
      };
      return {
        scale: clamped,
        x: localX - mousePointTo.x * clamped,
        y: localY - mousePointTo.y * clamped,
      };
    });
  };

  const finishTextInput = () => {
    if (!textInput) return;
    if (!textInput.text.trim()) { setTextInput(null); return; }
    const id = `${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const el: BoardElement = {
      id, type: 'text', x: textInput.x, y: textInput.y,
      width: textInput.width, height: textInput.height, text: textInput.text,
      fontSize, fontFamily, color, strokeWidth: 0, zIndex: 5,
      createdBy: userId, version: 1, updatedAt: Date.now(),
    };
    addElement(el);
    pushHistory({ type: 'add', element: el });
    sendOperation({ type: 'add', element: el });
    setTextInput(null);
  };

  const handleElementClick = (e: Konva.KonvaEventObject<MouseEvent>, el: BoardElement) => {
    if (tool !== 'select') return;
    e.cancelBubble = true;
    if (e.evt.shiftKey) {
      const next = selectedIds.includes(el.id)
        ? selectedIds.filter((id) => id !== el.id)
        : [...selectedIds, el.id];
      setSelectedIds(next);
    } else if (!selectedIds.includes(el.id)) {
      setSelected(el.id);
    }
  };

  const handleDragStart = (e: Konva.KonvaEventObject<DragEvent>, el: BoardElement) => {
    const ids = selectedIds.includes(el.id) ? selectedIds : [el.id];
    const movable = ids.map((id) => elementsMap.get(id))
      .filter((element): element is BoardElement => !!element && (isOwner || element.createdBy === userId));
    setSelectedIds(movable.map((element) => element.id));
    const nodes = new Map<string, Konva.Node>();
    for (const element of movable) {
      const node = stageRef.current?.findOne((candidate: Konva.Node) => candidate.id() === element.id);
      if (node) nodes.set(element.id, node);
    }
    groupDrag.current = { anchor: el.id, origin: elementOrigin(el), elements: movable, nodes };
    e.cancelBubble = true;
  };

  const handleDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    getPointerPosFromEvent(e.evt);
    const drag = groupDrag.current;
    if (!drag) return;
    const dx = e.target.x() - drag.origin.x, dy = e.target.y() - drag.origin.y;
    for (const element of drag.elements) {
      if (element.id === drag.anchor) continue;
      const origin = elementOrigin(element);
      drag.nodes.get(element.id)?.position({ x: origin.x + dx, y: origin.y + dy });
    }
  };

  const handleDragEnd = (e: Konva.KonvaEventObject<DragEvent>, el: BoardElement) => {
    getPointerPosFromEvent(e.evt);
    const drag = groupDrag.current;
    const origin = drag?.origin ?? elementOrigin(el);
    const dx = e.target.x() - origin.x, dy = e.target.y() - origin.y;
    const before = drag?.elements ?? [el];
    groupDrag.current = null;
    if (Math.abs(dx) + Math.abs(dy) < 1e-8) return;
    const changes = before.filter((element) => useBoardStore.getState().elements.has(element.id))
      .map((element) => ({ before: element, after: translateElement(element, dx, dy) }));
    for (const change of changes) {
      updateElement(change.after);
      sendOperation({ type: 'update', element: change.after });
    }
    if (changes.length) pushHistory({ type: 'update', element: changes[0].after, previous: changes[0].before, changes });
  };

  const handleTransformEnd = (e: Konva.KonvaEventObject<Event>, el: BoardElement) => {
    const node = e.target;
    const scaleX = node.scaleX(), scaleY = node.scaleY();
    node.scaleX(1); node.scaleY(1);
    const size = elementSize(el);
    const width = Math.max(5, Math.abs(size.width * scaleX));
    const height = Math.max(5, Math.abs(size.height * scaleY));
    const updated: BoardElement = {
      ...el, x: node.x(), y: node.y(),
      width, height,
    };
    if (el.type === 'ellipse') {
      updated.x -= width / 2;
      updated.y -= height / 2;
      updated.radius = undefined;
    }
    if (el.points) {
      updated.points = el.points.map((p, i) => p * (i % 2 === 0 ? scaleX : scaleY));
    }
    updateElement(updated);
    pushHistory({ type: 'update', element: updated, previous: el });
    sendOperation({ type: 'update', element: updated });
  };

  const buildCommonProps = (el: BoardElement, isDraft: boolean) => {
    const isSelected = selectedIds.includes(el.id);
    const isHovered = hoveredId === el.id;
    const isEraserHover = tool === 'eraser' && isHovered;
    const isSelectHover = tool === 'select' && isHovered;
    const canInteract = tool === 'select' && (isOwner || el.createdBy === userId) && !isDraft;

    let glowColor: string | undefined;
    let glowBlur = 0;
    if (isDraft) { glowColor = '#2ecc71'; glowBlur = 16; }
    else if (isEraserHover) { glowColor = '#ff6b6b'; glowBlur = 12; }
    else if (isSelected) { glowColor = '#2563eb'; glowBlur = 14; }
    else if (isSelectHover) { glowColor = '#60a5fa'; glowBlur = 8; }

    return {
      key: el.id, id: el.id, x: el.x, y: el.y,
      draggable: canInteract,
      onClick: (e: Konva.KonvaEventObject<MouseEvent>) => handleElementClick(e, el),
      onTap: (e: Konva.KonvaEventObject<MouseEvent>) => handleElementClick(e, el),
      onMouseEnter: () => setHoveredId(el.id),
      onMouseLeave: () => setHoveredId(null),
      onDragStart: (e: Konva.KonvaEventObject<DragEvent>) => handleDragStart(e, el),
      onDragMove: handleDragMove,
      onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => handleDragEnd(e, el),
      onTransformEnd: (e: Konva.KonvaEventObject<Event>) => handleTransformEnd(e, el),
      opacity: isDraft ? 0.9 : 1,
      shadowColor: glowColor, shadowBlur: glowBlur,
      shadowOpacity: glowColor ? 1 : 0,
    };
  };

  const renderElement = (el: BoardElement, isDraft = false) => {
    const props = buildCommonProps(el, isDraft);
    const ls = el.lineStyle || 'solid';
    const dash = ls === 'dashed' ? [10, 6] : ls === 'dotted' ? [2, 6] : undefined;

    if (['pen', 'polyline', 'line'].includes(el.type) && el.points) {
      return <StrokeShape key={el.id} el={el} commonProps={props} />;
    }
    if (el.type === 'rect') {
      return <Rect {...props} width={el.width} height={el.height} stroke={el.color} strokeWidth={el.strokeWidth} fill={el.fill || 'transparent'} dash={dash} />;
    }
    if (el.type === 'ellipse') {
      const { width, height } = elementSize(el);
      return (
        <Ellipse {...props} x={el.x + width / 2} y={el.y + height / 2} radiusX={Math.abs(width / 2)} radiusY={Math.abs(height / 2)}
          stroke={el.color} strokeWidth={el.strokeWidth} fill={el.fill || 'transparent'} dash={dash}
        />
      );
    }
    if (el.type === 'triangle') {
      return <TriangleShape el={el} commonProps={props} />;
    }
    if (el.type === 'diamond') {
      return <DiamondShape el={el} commonProps={props} />;
    }
    if (el.type === 'star') {
      return <StarShape el={el} commonProps={props} />;
    }
    if (el.type === 'text' && el.text) {
      return <Text {...props} text={el.text} fontSize={el.fontSize || 16} fontFamily={el.fontFamily || 'Arial'} fill={el.color} width={el.width ? Math.abs(el.width) - 10 : undefined} padding={5} />;
    }
    if (el.type === 'image' && el.imageUrl) {
      return <KonvaImageElement key={el.id} el={el} commonProps={props} />;
    }
    return null;
  };

  const renderGrid = () => {
    if (background === 'plain') return null;
    const lines: JSX.Element[] = [];
    const GRID_SIZE = 20;
    const RANGE = 3000;

    if (background === 'light-grid' || background === 'dark-grid') {
      const stroke = background === 'light-grid' ? '#ddd' : '#555';
      for (let x = -RANGE; x <= RANGE; x += GRID_SIZE) {
        lines.push(<Line key={`v${x}`} points={[x, -RANGE, x, RANGE]} stroke={stroke} strokeWidth={0.5} listening={false} />);
      }
      for (let y = -RANGE; y <= RANGE; y += GRID_SIZE) {
        lines.push(<Line key={`h${y}`} points={[-RANGE, y, RANGE, y]} stroke={stroke} strokeWidth={0.5} listening={false} />);
      }
    }
    if (background === 'dots') {
      for (let x = -RANGE; x <= RANGE; x += 40) {
        for (let y = -RANGE; y <= RANGE; y += 40) {
          lines.push(<Rect key={`d${x}-${y}`} x={x} y={y} width={2} height={2} fill="#bbb" listening={false} />);
        }
      }
    }
    if (background === 'lines') {
      for (let y = -RANGE; y <= RANGE; y += GRID_SIZE) {
        lines.push(<Line key={`h${y}`} points={[-RANGE, y, RANGE, y]} stroke="#ddd" strokeWidth={0.5} listening={false} />);
      }
    }
    return lines;
  };

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%', height: '100%',
        position: 'absolute', top: 0, left: 0,
        overflow: 'hidden',
        backgroundColor: background === 'dark-grid' ? '#333' : '#fafafa',
      }}
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDblClick={() => { if (tool === 'polyline') finishPolyline(); }}
        onDblTap={() => { if (tool === 'polyline') finishPolyline(); }}
        onTouchStart={handleMouseDown as any}
        onTouchMove={handleMouseMove as any}
        onTouchEnd={handleMouseUp}
        onWheel={handleWheel}
        style={{
          cursor: isPanning ? 'grabbing'
            : tool === 'hand' ? 'grab'
            : tool === 'select' ? 'default'
            : tool === 'eraser' ? 'cell'
            : 'crosshair',
        }}
      >
        <Layer listening={false}>
          <Group x={viewport.x} y={viewport.y} scaleX={viewport.scale} scaleY={viewport.scale}>
            {renderGrid()}
          </Group>
        </Layer>

        <Layer>
          <Group x={viewport.x} y={viewport.y} scaleX={viewport.scale} scaleY={viewport.scale}>
            <Group ref={contentRef}>{elements.map((el) => renderElement(el))}</Group>
            {draftElement && renderElement(draftElement.type === 'polyline' && polylinePointer
              ? { ...draftElement, points: [...(draftElement.points || []), polylinePointer.x, polylinePointer.y] }
              : draftElement, true)}

            {/* Рамка выделения */}
            {selectionBox && (
              <Rect
                x={Math.min(selectionBox.x1, selectionBox.x2)}
                y={Math.min(selectionBox.y1, selectionBox.y2)}
                width={Math.abs(selectionBox.x2 - selectionBox.x1)}
                height={Math.abs(selectionBox.y2 - selectionBox.y1)}
                stroke="#2563eb"
                strokeWidth={1}
                dash={[4, 4]}
                fill="rgba(37, 99, 235, 0.1)"
                listening={false}
              />
            )}
          </Group>
        </Layer>

        <Layer>
          {selectedId && selectedIds.length === 1 && tool === 'select' && (
            <Transformer
              ref={trRef}
              rotateEnabled={false}
              keepRatio={false}
              enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
              boundBoxFunc={(oldBox, newBox) => (newBox.width < 10 || newBox.height < 10 ? oldBox : newBox)}
            />
          )}
        </Layer>

        <Layer listening={false}>
          {Array.from(cursors.values()).map((c) => {
            const sx = c.x * viewport.scale + viewport.x;
            const sy = c.y * viewport.scale + viewport.y;
            return (
              <Group key={c.socketId} x={sx} y={sy}>
                <Line points={[0, 0, 0, 16, 4, 12]} stroke={c.color} strokeWidth={2} fill={c.color} closed />
                <Rect x={6} y={18} width={c.userName.length * 7 + 12} height={20} fill={c.color} cornerRadius={4} />
                <Text x={12} y={22} text={c.userName} fontSize={12} fill="#fff" />
              </Group>
            );
          })}
        </Layer>
      </Stage>
      <button className="btn-secondary" title="Скачать все объекты доски в PNG" style={{ position: 'absolute', bottom: 20, right: 20, zIndex: 20 }}
        onClick={() => { try { if (contentRef.current && contentRef.current.find('Image').length !== elements.filter(el => el.type === 'image').length) throw new Error('Дождитесь загрузки всех изображений'); if (contentRef.current) exportBoardPNG(contentRef.current, 'not-miro', background === 'dark-grid'); }
          catch (error) { toast.error(error instanceof Error ? error.message : 'Не удалось скачать PNG'); } }}>Скачать PNG</button>

      {tool === 'polyline' && (
        <div style={{ position: 'absolute', bottom: 20, left: '50%', transform: 'translateX(-50%)',
          padding: '8px 12px', background: '#fff', borderRadius: 8, pointerEvents: 'none' }}>
          Клик — вершина · Двойной клик — завершить · Esc — отменить
        </div>
      )}

      {textInput && (
        <div
          style={{
            position: 'absolute',
            top: textInput.y * viewport.scale + viewport.y,
            left: textInput.x * viewport.scale + viewport.x,
            width: textInput.width * viewport.scale,
            height: textInput.height * viewport.scale,
            zIndex: 100,
          }}
        >
          <div style={{ position: 'absolute', inset: -2, border: '2px dashed #2ecc71', borderRadius: 4, pointerEvents: 'none' }} />
          <textarea
            ref={textInputRef}
            value={textInput.text}
            onChange={(e) => setTextInput({ ...textInput, text: e.target.value })}
            onBlur={finishTextInput}
            onKeyDown={(e) => { if (e.key === 'Escape') finishTextInput(); }}
            style={{
              width: '100%', height: '100%', padding: '4px 6px',
              border: 'none', outline: 'none', resize: 'none',
              fontSize: fontSize * viewport.scale, fontFamily, color,
              background: 'rgba(255,255,255,0.85)', lineHeight: 1.2, boxSizing: 'border-box',
            }}
            placeholder="Введите текст..."
          />
        </div>
      )}
    </div>
  );
}
