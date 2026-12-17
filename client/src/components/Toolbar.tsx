import { Frame, Paperclip, Plus, ThumbsUp } from 'lucide-react';
import {
  framesMenu,
  ToolTiles,
  toolCatalog,
  toolDragType,
  useToolsLayout,
  type WidgetTool,
} from '../boardTools/catalog';
import type { FrameFormat } from '../boardTools/model';
import { uploadKinds } from '../boardTools/Files';
import { ReactionPicker, activityReaction } from '../boardTools/Activity';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  DraftingCompass,
  Ellipsis,
  Eraser,
  Hand,
  ImagePlus,
  MousePointer2,
  PaintBucket,
  PanelLeftOpen,
  Redo2,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { useBoardStore } from '../store/board';
import type { Tool } from '../types';
import { shapes } from '../drawing';
import { brushes, BrushCatalog, EraserCatalog, ShapeCatalog, ShapeIcon } from './ToolCatalog';
import { ToolOptions } from './ToolOptions';
import './Toolbar.css';
import { isEditableTarget } from '../utils/dom';
import { useAnchoredPanel } from '../utils/overlayPosition';

interface ToolbarProps {
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onOpenSettings: (anchor: HTMLButtonElement) => void;
  onInsertImage: (file: File) => Promise<void>;
  onExport: () => void;
  userId: string;
  onWidget: (kind: WidgetTool) => void;
  onFile: (file: File) => void;
  reactionPoint: () => { x: number; y: number } | null;
  onImport: (file: File) => void;
}

type Pane =
  | 'tools'
  | 'shape'
  | 'pen'
  | 'eraser'
  | 'options'
  | 'more'
  | 'frames'
  | 'extra'
  | 'files'
  | 'reactions';
type Item = {
  label: string;
  icon: ReactNode;
  run: (button: HTMLButtonElement) => void;
  active?: boolean;
  disabled?: boolean;
  pane?: Pane;
};

export function Toolbar({
  onUndo,
  onRedo,
  onClear,
  canUndo,
  canRedo,
  onOpenSettings,
  onInsertImage,
  onExport,
  onImport,
  userId,
  onWidget,
  onFile,
  reactionPoint,
}: ToolbarProps) {
  const tool = useBoardStore((s) => s.tool);
  const setTool = useBoardStore((s) => s.setTool);
  const { brush, shape, eraserMode } = useBoardStore((s) => s.options);
  const hidden = useBoardStore((s) => s.personal.hideToolbar);
  const isOwner = useBoardStore((s) => s.isOwner);
  const setPersonal = useBoardStore((s) => s.setPersonal);
  const color = useBoardStore((s) => s.color);
  const [pane, setPane] = useState<Pane | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>();
  const anchor = useCallback(() => trigger.current?.getBoundingClientRect(), [pane]);
  useAnchoredPanel(popup, pane && !hidden ? anchor : undefined, 'side');
  const layout = useToolsLayout(userId);
  const json = useRef<HTMLInputElement>(null);
  const close = () => setPane(null);
  const toggle = (id: Pane) => setPane((current) => (current === id ? null : id));

  useEffect(() => {
    if (!pane) return;
    const dismiss = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setPane(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isEditableTarget(e.target)) {
        e.stopPropagation();
        setPane(null);
      }
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [pane]);

  if (hidden)
    return (
      <button
        className="show-tools icon-btn"
        aria-label="Показать инструменты"
        title="Показать инструменты"
        onClick={() => setPersonal({ hideToolbar: false })}
      >
        <PanelLeftOpen size={20} />
      </button>
    );

  const BrushIcon = brushes[brush].icon;
  const choose = (id: Tool, label: string, icon: ReactNode, panel?: Pane): Item => ({
    label,
    icon,
    active: tool === id,
    pane: panel,
    run: () => {
      if (tool !== id) setTool(id);
      if (panel) toggle(panel);
      else close();
    },
  });
  const action = (
    label: string,
    icon: ReactNode,
    callback: () => void,
    disabled = false
  ): Item => ({
    label,
    icon,
    disabled,
    run: () => {
      close();
      callback();
    },
  });

  const main: Item[] = [
    choose('select', 'Выделить', <MousePointer2 />),
    choose('hand', 'Рука', <Hand />),
    choose('pen', 'Рисование', <BrushIcon />, 'pen'),
    choose('eraser', 'Ластик', <Eraser />, 'eraser'),
    choose('shape', 'Фигуры', <ShapeIcon id={shape} />, 'shape'),
    choose('compass', 'Циркуль', <DraftingCompass />),
    choose('bucket', 'Заливка', <PaintBucket />),
    choose('text', 'Текст', <Type />),
    {
      label: 'Фрейм',
      icon: <Frame />,
      pane: 'frames',
      active: tool === 'frame',
      run: () => toggle('frames'),
    },
    { label: 'Загрузить файл', icon: <Paperclip />, pane: 'files', run: () => toggle('files') },
    { label: 'Реакции', icon: <ThumbsUp />, pane: 'reactions', run: () => toggle('reactions') },
    ...layout.pinned.map((id) => {
      const [, label, Icon] = toolCatalog.find(([name]) => name === id)!;
      return action(label, <Icon />, () => onWidget(id));
    }),
    { label: 'Другие инструменты', icon: <Plus />, pane: 'extra', run: () => toggle('extra') },
  ];
  const current = main.find((item) => item.active) ?? main[0];
  const configurable = ['pen', 'shape', 'compass', 'text', 'bucket', 'eraser'].includes(tool);
  const toolLabel =
    tool === 'pen'
      ? brushes[brush].label
      : tool === 'shape'
        ? shapes.find((s) => s.id === shape)?.name
        : tool === 'eraser'
          ? eraserMode === 'partial'
            ? 'Частичное стирание'
            : 'Объект целиком'
          : current.label;
  const optionsButton = {
    label: configurable ? 'Параметры инструмента' : 'Действия с доской',
    icon: (
      <>
        <SlidersHorizontal />
        {configurable && tool !== 'eraser' && (
          <i className="ink-dot" style={{ backgroundColor: color }} />
        )}
      </>
    ),
    pane: 'options' as const,
    run: () => toggle('options'),
  };
  const undo = action('Отменить', <Undo2 />, onUndo, !canUndo);
  const redo = action('Повторить', <Redo2 />, onRedo, !canRedo);
  const download = action('Скачать', <Download />, onExport);
  const settings: Item = {
    label: 'Настройки доски',
    icon: <Settings2 />,
    run: (button) => {
      close();
      onOpenSettings(button);
    },
  };
  const extra = isOwner
    ? [
        action('Импорт JSON', <Upload />, () => json.current?.click()),
        action('Очистить доску', <Trash2 />, onClear),
      ]
    : [];
  const quick = [undo, redo, download, settings, ...extra];
  const titles = {
    tools: 'Инструменты',
    pen: 'Рисование',
    eraser: 'Ластик',
    shape: 'Фигуры',
    options: configurable ? toolLabel : 'Действия с доской',
    more: 'Ещё',
    frames: 'Фрейм',
    extra: 'Другие инструменты',
    files: 'Загрузить файл',
    reactions: 'Реакции',
  };
  const render = ({ icon, label, active, disabled, run, pane: target }: Item) => (
    <button
      key={label}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      aria-expanded={target ? pane === target : undefined}
      disabled={disabled}
      onClick={(event) => {
        if (target && event.currentTarget.closest('.desktop-dock'))
          trigger.current = event.currentTarget;
        run(event.currentTarget);
      }}
    >
      {icon}
      <span className="dock-label">{label}</span>
      {target && target !== 'options' && target !== 'more' && (
        <ChevronRight className="dock-arrow" size={10} />
      )}
    </button>
  );

  return (
    <div ref={root} className="tool-dock">
      <input
        hidden
        ref={fileInput}
        type="file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      <input
        hidden
        ref={json}
        type="file"
        accept=".json,application/json"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) onImport(file);
        }}
      />
      <nav
        className="desktop-dock dock-surface"
        aria-label="Инструменты"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes(toolDragType)) event.preventDefault();
        }}
        onDrop={(event) => {
          const tool = event.dataTransfer.getData(toolDragType) as WidgetTool;
          if (!layout.order.includes(tool)) return;
          event.preventDefault();
          if (!layout.pinned.includes(tool)) layout.pin(tool);
        }}
      >
        {main.map(render)}
        {configurable && render(optionsButton)}
        <hr />
        {[undo, redo, download, settings].map(render)}
        {isOwner &&
          render({ label: 'Ещё', icon: <Ellipsis />, run: () => toggle('more'), pane: 'more' })}
      </nav>
      <nav className="mobile-dock dock-surface" aria-label="Инструменты">
        <button
          onClick={() => (pane ? close() : setPane('tools'))}
          aria-expanded={!!pane}
          aria-label={pane ? 'Свернуть инструменты' : `Открыть инструменты, выбран — ${toolLabel}`}
          title={toolLabel}
          aria-pressed="true"
        >
          {pane ? <X /> : current.icon}
        </button>
        {render(optionsButton)}
        <div className="quick-undo">{render(undo)}</div>
      </nav>
      {pane && (
        <section
          key={pane}
          ref={popup}
          className={`tool-popup dock-surface pane-${pane}`}
          aria-label={titles[pane]}
        >
          <header>
            {pane !== 'tools' && (
              <button
                className="icon-btn dock-back"
                aria-label="К инструментам"
                onClick={() => setPane('tools')}
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <h2>{titles[pane]}</h2>
            {pane !== 'options' && pane !== 'more' && configurable && render(optionsButton)}
            <button className="icon-btn" aria-label="Закрыть меню" onClick={close}>
              <X size={18} />
            </button>
          </header>
          <div className="tool-scroll">
            {pane === 'tools' && (
              <div className="tool-launcher">
                {main.map(render)}
                <hr />
                {quick.map(render)}
              </div>
            )}
            {pane === 'shape' && <ShapeCatalog done={close} />}
            {pane === 'pen' && <BrushCatalog done={close} />}
            {pane === 'eraser' && <EraserCatalog done={close} />}
            {pane === 'options' &&
              (configurable ? (
                <ToolOptions />
              ) : (
                <div className="quick-actions">{quick.map(render)}</div>
              ))}
            {pane === 'frames' &&
              framesMenu((format: FrameFormat) => {
                useBoardStore.setState({ frameFormat: format });
                setTool('frame');
                close();
              })}
            {pane === 'extra' && (
              <ToolTiles
                layout={layout}
                pick={(id) => {
                  close();
                  onWidget(id);
                }}
              />
            )}
            {pane === 'files' && (
              <div className="frame-options">
                {uploadKinds.map(([label, accept]) => (
                  <button
                    key={label}
                    onClick={() => {
                      close();
                      if (fileInput.current) {
                        fileInput.current.accept = accept;
                        fileInput.current.click();
                      }
                    }}
                  >
                    <Paperclip size={16} />
                    {label}
                  </button>
                ))}
              </div>
            )}
            {pane === 'reactions' && (
              <ReactionPicker
                send={(icon) => {
                  activityReaction(icon, reactionPoint());
                  close();
                }}
              />
            )}
            {pane === 'more' && <div className="quick-actions">{extra.map(render)}</div>}
          </div>
        </section>
      )}
    </div>
  );
}
