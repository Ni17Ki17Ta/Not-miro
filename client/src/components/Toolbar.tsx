import { useRef } from 'react';
import { useBoardStore } from '../store/board';
import { api } from '../api/client';
import type { Tool, LineStyle } from '../types';
import selectIcon from '../assets/toolbar/select.png';
import penIcon from '../assets/toolbar/pen.png';
import eraserIcon from '../assets/toolbar/eraser.png';
import starIcon from '../assets/toolbar/star.png';
import textIcon from '../assets/toolbar/text.png';
import imageIcon from '../assets/toolbar/image.png';
import paletteIcon from '../assets/toolbar/palette.png';
import settingsIcon from '../assets/toolbar/settings.png';
import handIcon from '../assets/toolbar/hand.png';
import rectIcon from '../assets/toolbar/rect.png';
import ellipseIcon from '../assets/toolbar/ellipse.png';
import triangleIcon from '../assets/toolbar/triangle.png';
import diamondIcon from '../assets/toolbar/diamond.png';
import lineIcon from '../assets/toolbar/line.png';
import polylineIcon from '../assets/toolbar/polyline.png';
import solidIcon from '../assets/toolbar/solid.png';
import dashedIcon from '../assets/toolbar/dashed.png';
import dottedIcon from '../assets/toolbar/dotted.png';
import wavyIcon from '../assets/toolbar/wavy.png';
import undoIcon from '../assets/toolbar/undo.png';
import redoIcon from '../assets/toolbar/redo.png';
import clearIcon from '../assets/toolbar/clear.png';

const TOOLS: { id: Tool; label: string; image: string }[] = [
  { id: 'select', label: 'Выделить', image: selectIcon },
  { id: 'hand', label: 'Рука', image: handIcon },
  { id: 'pen', label: 'Карандаш', image: penIcon },
  { id: 'eraser', label: 'Ластик', image: eraserIcon },
  { id: 'rect', label: 'Прямоугольник', image: rectIcon },
  { id: 'ellipse', label: 'Эллипс', image: ellipseIcon },
  { id: 'triangle', label: 'Треугольник', image: triangleIcon },
  { id: 'diamond', label: 'Ромб', image: diamondIcon },
  { id: 'star', label: 'Звезда', image: starIcon },
  { id: 'line', label: 'Линия', image: lineIcon },
  { id: 'polyline', label: 'Прямая по точкам', image: polylineIcon },
  { id: 'text', label: 'Текст', image: textIcon },
  { id: 'image', label: 'Картинка', image: imageIcon },
];

// Alpha bounds keep visible icons aligned despite different transparent margins.
const ICON_FRAMES: Record<string, [number, number, number, number, number, number]> = {
  [clearIcon]: [1254, 1254, 182, 113, 1069, 1151],
  [dashedIcon]: [1254, 1254, 148, 590, 1106, 664],
  [diamondIcon]: [1254, 1254, 200, 113, 1052, 1140],
  [dottedIcon]: [1402, 1122, 125, 484, 1277, 639],
  [ellipseIcon]: [1254, 1254, 176, 148, 1054, 1133],
  [eraserIcon]: [1254, 1254, 111, 133, 1138, 1164],
  [handIcon]: [1254, 1254, 120, 115, 1104, 1163],
  [imageIcon]: [1254, 1254, 167, 190, 1081, 1103],
  [lineIcon]: [1254, 1254, 181, 188, 1075, 1078],
  [paletteIcon]: [1254, 1254, 177, 192, 1051, 1083],
  [penIcon]: [1254, 1254, 149, 151, 1105, 1111],
  [polylineIcon]: [1254, 1254, 112, 233, 1137, 1083],
  [rectIcon]: [1254, 1254, 107, 305, 1145, 957],
  [redoIcon]: [1254, 1254, 169, 179, 1108, 1124],
  [selectIcon]: [1254, 1254, 171, 146, 1072, 1076],
  [settingsIcon]: [1254, 1254, 151, 154, 1097, 1093],
  [solidIcon]: [1402, 1122, 139, 531, 1263, 592],
  [starIcon]: [1254, 1254, 142, 174, 1110, 1090],
  [textIcon]: [1254, 1254, 164, 171, 1082, 1083],
  [triangleIcon]: [1254, 1254, 138, 209, 1114, 1060],
  [undoIcon]: [1254, 1254, 167, 174, 1039, 1105],
  [wavyIcon]: [1254, 1254, 84, 500, 1159, 773],
};

function ToolbarIcon({ src }: { src: string }) {
  const [canvasWidth, canvasHeight, left, top, right, bottom] = ICON_FRAMES[src];
  const width = right - left;
  const height = bottom - top;
  const scale = 28 / Math.max(width, height);

  return (
    <span aria-hidden="true" style={{ position: 'relative', display: 'block', width: 28, height: 28, flexShrink: 0 }}>
      <img src={src} alt="" draggable={false} style={{
        position: 'absolute', display: 'block', maxWidth: 'none',
        width: canvasWidth * scale, height: canvasHeight * scale,
        left: (28 - width * scale) / 2 - left * scale,
        top: (28 - height * scale) / 2 - top * scale,
      }} />
    </span>
  );
}

const COLORS = ['#1a1a1a', '#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', '#1abc9c'];
const LINE_STYLES: { id: LineStyle; label: string; image: string }[] = [
  { id: 'solid', label: 'Сплошная', image: solidIcon },
  { id: 'dashed', label: 'Пунктир', image: dashedIcon },
  { id: 'dotted', label: 'Точки', image: dottedIcon },
  { id: 'wavy', label: 'Волнистая', image: wavyIcon },
];
const FONTS = ['Arial', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana'];
const FONT_SIZES = [12, 16, 20, 24, 32, 48];

interface ToolbarProps {
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onOpenSettings: () => void;
  userId: string;
  boardId: string;
  viewport: { x: number; y: number; scale: number };
}

export function Toolbar({
  onUndo, onRedo, onClear, canUndo, canRedo, onOpenSettings, userId, boardId, viewport,
}: ToolbarProps) {
  const tool = useBoardStore((s) => s.tool);
  const setTool = useBoardStore((s) => s.setTool);
  const color = useBoardStore((s) => s.color);
  const setColor = useBoardStore((s) => s.setColor);
  const strokeWidth = useBoardStore((s) => s.strokeWidth);
  const setStrokeWidth = useBoardStore((s) => s.setStrokeWidth);
  const lineStyle = useBoardStore((s) => s.lineStyle);
  const setLineStyle = useBoardStore((s) => s.setLineStyle);
  const fontSize = useBoardStore((s) => s.fontSize);
  const setFontSize = useBoardStore((s) => s.setFontSize);
  const fontFamily = useBoardStore((s) => s.fontFamily);
  const setFontFamily = useBoardStore((s) => s.setFontFamily);
  const isOwner = useBoardStore((s) => s.isOwner);
  const selectedId = useBoardStore((s) => s.selectedId);
  const elements = useBoardStore((s) => s.elements);
  const addElement = useBoardStore((s) => s.addElement);
  const pushHistory = useBoardStore((s) => s.pushHistory);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedElement = selectedId ? elements.get(selectedId) : null;
  const isTextSelected = selectedElement?.type === 'text' || tool === 'text';

  const compressImage = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new window.Image();
        img.src = event.target?.result as string;
        img.onload = () => {
          const MAX_DIM = 1000;
          let w = img.width, h = img.height;
          if (w > MAX_DIM || h > MAX_DIM) {
            if (w > h) { h = (MAX_DIM / w) * h; w = MAX_DIM; }
            else { w = (MAX_DIM / h) * w; h = MAX_DIM; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('No canvas context'));
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        };
        img.onerror = () => reject(new Error('Image load error'));
      };
      reader.onerror = () => reject(new Error('File read error'));
      reader.readAsDataURL(file);
    });

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (fileInputRef.current) fileInputRef.current.value = '';
    try {
      const compressedBase64 = await compressImage(file);
      if (compressedBase64.length > 2 * 1024 * 1024) {
        alert('Картинка слишком большая. Выберите изображение поменьше.');
        return;
      }
      const img = new window.Image();
      img.src = compressedBase64;
      img.onload = async () => {
        const maxW = 300;
        let w = img.width, h = img.height;
        if (w > maxW) { h = (maxW / w) * h; w = maxW; }
        const centerX = (window.innerWidth / 2 - viewport.x) / viewport.scale;
        const centerY = (window.innerHeight / 2 - viewport.y) / viewport.scale;
        const newEl = {
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'image' as const,
          x: centerX - w / 2, y: centerY - h / 2,
          width: w, height: h,
          imageUrl: compressedBase64,
          color: '#000', strokeWidth: 0,
          zIndex: 5,
          createdBy: userId, version: 1, updatedAt: Date.now(),
        };
        try {
          await api.post(`/boards/${boardId}/elements`, { element: newEl });
        } catch (err) {
          console.error('Failed to save image via HTTP:', err);
          alert('Не удалось сохранить картинку.');
          return;
        }
        addElement(newEl);
        pushHistory({ type: 'add', element: newEl });
      };
    } catch (err) {
      alert('Не удалось загрузить картинку');
      console.error(err);
    }
  };

  const btnStyle = (active: boolean): React.CSSProperties => ({
    width: 40, height: 40, flexShrink: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: 8, fontSize: 16,
    background: active ? '#007bff' : '#f0f0f0',
    color: active ? '#fff' : '#333',
    transition: 'background 0.15s',
  });

  return (
    <div
      style={{
        position: 'absolute', top: 70, left: '50%', transform: 'translateX(-50%)',
        display: 'flex', alignItems: 'center', gap: 4, padding: 8,
        background: '#fff', borderRadius: 12, boxShadow: '0 2px 16px rgba(0,0,0,0.12)',
        zIndex: 10, flexWrap: 'wrap', maxWidth: 'calc(100vw - 40px)',
      }}
    >
      {TOOLS.map((t) => (
        <button
          key={t.id}
          onClick={() => {
            setTool(t.id);
            if (t.id === 'image') fileInputRef.current?.click();
          }}
          style={btnStyle(tool === t.id)}
          title={t.label}
          aria-label={t.label}
        >
          <ToolbarIcon src={t.image} />
        </button>
      ))}

      <input type="file" accept="image/*" ref={fileInputRef} onChange={handleImageUpload} style={{ display: 'none' }} />

      <div style={{ width: 1, height: 32, background: '#ddd', margin: '0 6px' }} />

      {COLORS.map((c) => (
        <button
          key={c}
          onClick={() => setColor(c)}
          style={{
            ...btnStyle(false),
            border: color === c ? '2px solid #007bff' : '2px solid transparent',
          }}
          title={c}
          aria-label={`Цвет ${c}`}
        >
          <span style={{ width: 24, height: 24, borderRadius: '50%', background: c,
            boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
        </button>
      ))}

      <label
        style={{
          ...btnStyle(false), position: 'relative', cursor: 'pointer',
          overflow: 'hidden',
        }}
        title="Свой цвет"
      >
        <ToolbarIcon src={paletteIcon} />
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)}
          aria-label="Свой цвет"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, border: 'none', padding: 0, cursor: 'pointer' }} />
      </label>

      <div style={{ width: 1, height: 32, background: '#ddd', margin: '0 6px' }} />

      {LINE_STYLES.map((ls) => (
        <button key={ls.id} onClick={() => setLineStyle(ls.id)}
          style={{
            ...btnStyle(lineStyle === ls.id),
            border: lineStyle === ls.id ? '1px solid #007bff' : '1px solid transparent',
          }}
          title={ls.label}
          aria-label={ls.label}
        >
          <ToolbarIcon src={ls.image} />
        </button>
      ))}

      <div style={{ width: 1, height: 32, background: '#ddd', margin: '0 6px' }} />

      <input type="range" min={1} max={10} value={strokeWidth}
        onChange={(e) => setStrokeWidth(Number(e.target.value))}
        style={{ width: 80, cursor: 'pointer' }}
        title={`Толщина ${strokeWidth}px`} />

      {isTextSelected && (
        <>
          <div style={{ width: 1, height: 32, background: '#ddd', margin: '0 6px' }} />
          <select value={fontFamily} onChange={(e) => setFontFamily(e.target.value)}
            style={{ padding: 6, borderRadius: 6, border: '1px solid #ddd' }}>
            {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          <select value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))}
            style={{ padding: 6, borderRadius: 6, border: '1px solid #ddd' }}>
            {FONT_SIZES.map((s) => <option key={s} value={s}>{s}px</option>)}
          </select>
        </>
      )}

      <div style={{ width: 1, height: 32, background: '#ddd', margin: '0 6px' }} />

      <button onClick={onUndo} disabled={!canUndo}
        style={{ ...btnStyle(false), opacity: canUndo ? 1 : 0.4 }} title="Отменить (Ctrl+Z)" aria-label="Отменить">
        <ToolbarIcon src={undoIcon} />
      </button>
      <button onClick={onRedo} disabled={!canRedo}
        style={{ ...btnStyle(false), opacity: canRedo ? 1 : 0.4 }} title="Повторить (Ctrl+Y)" aria-label="Повторить">
        <ToolbarIcon src={redoIcon} />
      </button>

      <button onClick={onOpenSettings} style={btnStyle(false)} title="Настройки доски" aria-label="Настройки доски">
        <ToolbarIcon src={settingsIcon} />
      </button>

      {isOwner && (
        <button onClick={onClear}
          style={{ ...btnStyle(false), background: '#fee' }}
          title="Очистить доску" aria-label="Очистить доску">
          <ToolbarIcon src={clearIcon} />
        </button>
      )}
    </div>
  );
}
