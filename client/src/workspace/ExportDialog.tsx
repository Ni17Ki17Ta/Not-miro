import { embedFilePreviews } from '../boardTools/Files';
import { withVisibleFlip } from '../boardTools/flipModel';
import { useEffect, useMemo, useState } from 'react';
import { Download, Scan } from 'lucide-react';
import { useBoardStore } from '../store/board';
import { downloadBlob, exportBoard } from '../utils/export';
import { Dialog, Numeric, Toggle } from './Dialog';
import {
  formats,
  makePlan,
  pixelSize,
  scopes,
  type ExportInput,
  type ExportOptions,
  type Format,
  type Scope,
} from './plan';
import { renderPage } from './render';
import type { Rect } from './settings';

export function ExportDialog({
  onClose,
  boardId,
  invite,
  title,
  selectArea,
  area,
  page = 0,
  selectionOnly = false,
  format: initialFormat = 'png',
}: {
  onClose: () => void;
  boardId: string;
  invite?: string;
  title: string;
  selectArea: () => void;
  area?: Rect;
  page?: number;
  selectionOnly?: boolean;
  format?: Format;
}) {
  const map = useBoardStore((s) => s.elements),
    settings = useBoardStore((s) => s.settings);
  const flipViews = useBoardStore((s) => s.flipViews);
  const selectedIds = useBoardStore((s) => s.selectedIds),
    view = useBoardStore((s) => s.viewport);
  const [name, setName] = useState(title),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(0);
  const [error, setError] = useState(''),
    [preview, setPreview] = useState(false),
    [previewUrl, setPreviewUrl] = useState('');
  const [options, setOptions] = useState<ExportOptions>({
    format: initialFormat,
    scope: area ? 'area' : selectionOnly ? 'selected' : 'board',
    page,
    scale: 2,
    quality: 0.9,
    background: true,
    grid: false,
    transparent: false,
    paper: settings.paper,
    landscape: settings.landscape,
    margin: 10,
    customWidth: 210,
    customHeight: 297,
    split: false,
    editable: false,
  });
  const control = <K extends keyof ExportOptions>(key: K, value: ExportOptions[K]) => {
    setOptions((previous) => ({ ...previous, [key]: value }));
    setError('');
  };
  const input = useMemo<ExportInput>(() => {
    const el = document.querySelector('[data-board-surface]');
    return {
      settings,
      elements: [...map.values()].map((item) => withVisibleFlip(item, flipViews)),
      selectedIds,
      area,
      visible: {
        x: -view.x / view.scale,
        y: -view.y / view.scale,
        width: (el?.clientWidth ?? innerWidth) / view.scale,
        height: (el?.clientHeight ?? innerHeight) / view.scale,
      },
    };
  }, [map, settings, selectedIds, area, view, flipViews]);
  const dimensions = useMemo(() => {
    try {
      const p = makePlan(input, options);
      return { ...pixelSize(p.rect, options.scale), pages: p.tiles.length };
    } catch {
      return null;
    }
  }, [input, options]);
  useEffect(() => {
    if (!preview || options.format === 'json') return;
    const controller = new AbortController();
    let active = true,
      href = '';
    const timer = setTimeout(async () => {
      try {
        const { rect, elements } = makePlan(input, options);
        const canvas = await renderPage(
          await embedFilePreviews(elements, boardId, invite, controller.signal),
          rect,
          settings,
          options,
          true,
        );
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
        if (active && blob) {
          href = URL.createObjectURL(blob);
          setPreviewUrl(href);
        }
      } catch {
        if (active) setPreviewUrl('');
      }
    }, 160);
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
      if (href) URL.revokeObjectURL(href);
      setPreviewUrl('');
    };
  }, [boardId, invite, input, options, preview, settings]);
  const format = options.format,
    isPrint = format === 'docx' || format === 'pdf',
    isRaster = ['png', 'jpeg', 'webp'].includes(format);
  async function download() {
    setBusy(true);
    setError('');
    setProgress(0);
    try {
      const chosen = new Set(makePlan(input, options).elements.map((el) => el.id));
      const elements =
        options.format === 'json'
          ? input.elements.filter((el) => el.widget?.kind !== 'file')
          : await embedFilePreviews(
              input.elements.filter((el) => chosen.has(el.id)),
              boardId,
              invite,
            );
      const blob = await exportBoard({ ...input, elements }, options, setProgress);
      downloadBlob(blob, name, format);
      setProgress(1);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось скачать доску');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Скачать доску"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button className="btn-secondary" disabled={busy} onClick={onClose}>
            Закрыть
          </button>
          <button
            className="btn-primary"
            disabled={busy || !dimensions}
            onClick={() => void download()}
          >
            <Download size={17} /> {busy ? 'Подготовка…' : 'Скачать'}
          </button>
        </>
      }
    >
      <fieldset disabled={busy} className="export-fields">
        <label className="ws-field">
          Название файла
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        </label>
        <label className="ws-field">
          Формат
          <select
            value={format}
            onChange={(e) => {
              const f = e.target.value as Format;
              setOptions((old) => ({
                ...old,
                format: f,
                transparent: f === 'jpeg' ? false : old.transparent,
              }));
            }}
          >
            {Object.entries(formats).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="ws-field">
          Область
          <select value={options.scope} onChange={(e) => control('scope', e.target.value as Scope)}>
            {Object.entries(scopes)
              .filter(([v]) => !['pages', 'page'].includes(v) || settings.mode === 'document')
              .map(([v, label]) => (
                <option key={v} value={v} disabled={v === 'selected' && !selectedIds.length}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        {options.scope === 'area' && (
          <button className="btn-secondary" onClick={selectArea}>
            <Scan size={16} /> {area ? 'Выбрать заново' : 'Выделить на доске'}
          </button>
        )}
        {options.scope === 'page' && (
          <Numeric
            label="Страница"
            value={options.page + 1}
            min={1}
            max={settings.pages}
            onChange={(v) => control('page', v - 1)}
          />
        )}
        {format !== 'json' && (
          <>
            {format !== 'svg' && (
              <label className="ws-field">
                Масштаб изображения
                <select
                  value={[1, 2, 3, 4].includes(options.scale) ? options.scale : 'custom'}
                  onChange={(e) => control('scale', Number(e.target.value))}
                >
                  <option value="custom" disabled>
                    Своё разрешение
                  </option>
                  {[1, 2, 3, 4].map((v) => (
                    <option key={v} value={v}>
                      {v}×
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(format === 'webp' || format === 'jpeg') && (
              <Numeric
                label="Качество, %"
                min={10}
                max={100}
                value={options.quality * 100}
                onChange={(v) => control('quality', v / 100)}
              />
            )}
            <Toggle
              label="Фон доски"
              checked={options.background}
              onChange={(v) => control('background', v)}
            />
            <Toggle label="Сетка" checked={options.grid} onChange={(v) => control('grid', v)} />
            {format !== 'jpeg' && (
              <Toggle
                label="Прозрачный фон"
                checked={options.transparent}
                onChange={(v) => control('transparent', v)}
              />
            )}
            {isPrint && (
              <>
                <label className="ws-field">
                  Бумага
                  <select
                    value={options.paper}
                    onChange={(e) => control('paper', e.target.value as ExportOptions['paper'])}
                  >
                    <option>A4</option>
                    <option>A3</option>
                    <option>A5</option>
                    <option value="custom">Свой размер</option>
                  </select>
                </label>
                <label className="ws-field">
                  Ориентация
                  <select
                    value={options.landscape ? 'landscape' : 'portrait'}
                    onChange={(e) => control('landscape', e.target.value === 'landscape')}
                  >
                    <option value="portrait">Книжная</option>
                    <option value="landscape">Альбомная</option>
                  </select>
                </label>
                {options.paper === 'custom' && (
                  <>
                    <Numeric
                      label="Ширина, мм"
                      min={40}
                      max={1000}
                      value={options.customWidth}
                      onChange={(v) => control('customWidth', v)}
                    />
                    <Numeric
                      label="Высота, мм"
                      min={40}
                      max={1000}
                      value={options.customHeight}
                      onChange={(v) => control('customHeight', v)}
                    />
                  </>
                )}
                <Numeric
                  label="Поля, мм"
                  min={0}
                  max={60}
                  value={options.margin}
                  onChange={(v) => control('margin', v)}
                />
                <Toggle
                  label="Разбить большую область на листы"
                  checked={options.split}
                  onChange={(v) => control('split', v)}
                />
                {format === 'docx' && (
                  <Toggle
                    label="Добавить редактируемый текст в приложение"
                    checked={options.editable}
                    onChange={(v) => control('editable', v)}
                  />
                )}
              </>
            )}
            {isRaster && dimensions && (
              <>
                <Numeric
                  label="Ширина файла, px"
                  min={1}
                  max={8192}
                  value={dimensions.width}
                  onChange={(width) => {
                    if (width === dimensions.width) return;
                    const { rect } = makePlan(input, options);
                    control('scale', width / rect.width);
                  }}
                />
                <output>
                  Размер файла: {dimensions.width} × {dimensions.height} px
                </output>
              </>
            )}
            {isPrint && dimensions && <output>Листов: {dimensions.pages}</output>}
            <Toggle label="Предварительный просмотр" checked={preview} onChange={setPreview} />
          </>
        )}
      </fieldset>
      {preview && previewUrl && format !== 'json' && (
        <div className="export-preview">
          <img src={previewUrl} alt="Предварительный просмотр области экспорта" />
        </div>
      )}
      {busy && <progress value={progress} max={1} aria-label="Подготовка файла" />}
      {error && (
        <p role="alert" className="ws-error">
          {error}
        </p>
      )}
    </Dialog>
  );
}
