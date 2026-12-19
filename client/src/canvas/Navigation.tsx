import { useEffect, useMemo, useRef, useState } from 'react';
import { Expand, Map as MapIcon, Minus, Plus } from 'lucide-react';
import { useBoardStore } from '../store/board';
import { isEditableTarget } from '../utils/dom';
import { bounds } from '../drawing';
import { state, union, selection } from './edit';
import { fit, zoomAt } from './render';
import { pageRect } from '../workspace/settings';

const levels = [10, 25, 50, 75, 100, 125, 150, 200, 300, 400, 500, 1000];
const center = () => ({ x: innerWidth / 2, y: innerHeight / 2 });
export function goToPage(index: number) {
  const s = state();
  s.setViewport(fit(pageRect(s.settings, index)));
}
export function Navigation({ page, onPage }: { page: number; onPage: (i: number) => void }) {
  const v = useBoardStore((s) => s.viewport);
  const map = useBoardStore((s) => s.personal.minimap);
  const settings = useBoardStore((s) => s.settings);
  const hasSelection = useBoardStore((s) => s.selectedIds.length > 0);
  const [open, setOpen] = useState(false),
    [percent, setPercent] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const setZoom = (n: number) =>
    state().setViewport((p) => zoomAt(p, center(), Math.max(0.1, Math.min(10, n))));
  const adjust = (n: number) => setZoom(state().viewport.scale * n);
  const all = () => {
    const s = state(),
      boxes = [...s.elements.values()].map(bounds);
    if (s.settings.mode === 'document')
      for (let i = 0; i < s.settings.pages; i++) boxes.push(pageRect(s.settings, i));
    s.setViewport(fit(union(boxes)));
  };
  const selected = () => {
    const items = selection();
    if (items.length) state().setViewport(fit(union(items.map(bounds))));
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        isEditableTarget(e.target) ||
        !document.activeElement?.matches('[data-board-surface]') ||
        document.querySelector('dialog[open]')
      )
        return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && ['+', '=', '-', '0'].includes(e.key)) {
        e.preventDefault();
        e.key === '0' ? setZoom(1) : adjust(e.key === '-' ? 1 / 1.25 : 1.25);
      }
      if (e.shiftKey && e.code === 'Digit1') {
        e.preventDefault();
        all();
      }
      if (e.shiftKey && e.code === 'Digit2') {
        e.preventDefault();
        selected();
      }
    };
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', close);
    };
  }, []);
  return (
    <div className="board-nav" ref={ref}>
      {map && <Minimap />}
      {settings.mode === 'document' && (
        <div className="page-nav">
          <button
            onClick={() => onPage(page - 1)}
            disabled={page < 1}
            aria-label="Предыдущая страница"
          >
            ‹
          </button>
          <span>
            {page + 1} / {settings.pages}
          </span>
          <button
            onClick={() => onPage(page + 1)}
            disabled={page >= settings.pages - 1}
            aria-label="Следующая страница"
          >
            ›
          </button>
        </div>
      )}
      {open && (
        <div className="zoom-menu">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (Number(percent) > 0) {
                setZoom(Number(percent) / 100);
                setPercent('');
                setOpen(false);
              }
            }}
          >
            <input
              aria-label="Масштаб в процентах"
              type="number"
              min={10}
              max={1000}
              placeholder={String(Math.round(v.scale * 100))}
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
            />
            <button className="btn-secondary">Применить</button>
          </form>
          <div className="zoom-levels">
            {levels.map((n) => (
              <button
                key={n}
                onClick={() => {
                  setZoom(n / 100);
                  setOpen(false);
                }}
              >
                {n}%
              </button>
            ))}
          </div>
          <button onClick={all}>Показать всю доску</button>
          <button onClick={selected} disabled={!hasSelection}>
            Показать выделение
          </button>
          <button onClick={() => state().setViewport({ x: 0, y: 0, scale: 1 })}>
            Вернуться к началу
          </button>
          <button
            disabled={!document.fullscreenEnabled}
            onClick={() => {
              const action = document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen();
              void action.catch(() => {});
            }}
          >
            <Expand size={16} /> Полноэкранный режим
          </button>
        </div>
      )}
      <div className="zoom-bar">
        <button
          aria-pressed={map}
          aria-label="Мини-карта"
          title={map ? 'Скрыть мини-карту' : 'Показать мини-карту'}
          onClick={() => state().setPersonal({ minimap: !map })}
        >
          <MapIcon size={17} />
        </button>
        <button aria-expanded={open} aria-label="Масштаб" onClick={() => setOpen(!open)}>
          {Math.round(v.scale * 100)}%
        </button>
        <button aria-label="Уменьшить масштаб" onClick={() => adjust(1 / 1.25)}>
          <Minus size={17} />
        </button>
        <button aria-label="Увеличить масштаб" onClick={() => adjust(1.25)}>
          <Plus size={17} />
        </button>
        <button aria-label="Сбросить масштаб" title="Сбросить масштаб" onClick={() => setZoom(1)}>
          1:1
        </button>
      </div>
    </div>
  );
}
function Minimap() {
  const view = useBoardStore((s) => s.viewport),
    items = useBoardStore((s) => s.elements);
  const canvas = useRef<HTMLCanvasElement>(null);
  const boxes = useMemo(() => [...items.values()].map(bounds), [items]);
  const all = useMemo(() => union(boxes), [boxes]);
  const scale = Math.min(180 / Math.max(all.width, 200), 96 / Math.max(all.height, 120));
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const rect = {
      x: -view.x / view.scale,
      y: -view.y / view.scale,
      width: innerWidth / view.scale,
      height: innerHeight / view.scale,
    };
    ctx.clearRect(0, 0, 192, 108);
    ctx.fillStyle = '#a59b8c';
    for (const b of boxes)
      ctx.fillRect(
        6 + (b.x - all.x) * scale,
        6 + (b.y - all.y) * scale,
        Math.max(1, b.width * scale),
        Math.max(1, b.height * scale)
      );
    ctx.strokeStyle = '#596c43';
    ctx.lineWidth = 2;
    ctx.strokeRect(
      6 + (rect.x - all.x) * scale,
      6 + (rect.y - all.y) * scale,
      rect.width * scale,
      rect.height * scale
    );
  }, [boxes, all, view, scale]);
  return (
    <div className="minimap">
      <canvas
        ref={canvas}
        width={192}
        height={108}
        aria-label="Мини-карта"
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect(),
            c = center();
          const x = all.x + (((e.clientX - rect.left) * 192) / rect.width - 6) / scale;
          const y = all.y + (((e.clientY - rect.top) * 108) / rect.height - 6) / scale;
          state().setViewport((v) => ({
            x: c.x - x * v.scale,
            y: c.y - y * v.scale,
            scale: v.scale,
          }));
        }}
      />
      <button
        aria-label="Скрыть мини-карту"
        onClick={() => state().setPersonal({ minimap: false })}
      >
        ×
      </button>
    </div>
  );
}
