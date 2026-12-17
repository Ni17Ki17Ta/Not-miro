import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Layers,
  Lock,
  MoreHorizontal,
  RefreshCw,
  X,
  Unlock,
} from 'lucide-react';
import { api, getErrorMessage } from '../api/client';
import { toast } from '../components/Toasts';
import { useBoardStore } from '../store/board';
import { state, editable, type Commit } from '../canvas/edit';
import { baseElement } from '../canvas/transform';
import { screen, world } from '../canvas/render';
import { downloadBlob } from '../utils/export';
import type { BoardElement } from '../types';
import { mimeFor, makePreviews, renderPdfPages } from './previews';
import { bounds } from '../drawing';
import { Dialog } from '../workspace/Dialog';
import { useAnchoredPanel } from '../utils/overlayPosition';
import { splitAttachmentName } from '../../../server/src/services/attachmentName';
import { isAxiosError } from 'axios';

export const uploadKinds = [
  ['Изображение, GIF', 'image/png,image/jpeg,image/webp,image/gif'],
  ['PDF', '.pdf,application/pdf'],
  ['Документ', '.docx'],
  ['Презентация', '.pptx'],
  ['Видео', 'video/*'],
  ['Аудио', 'audio/*'],
  ['Произвольный файл', ''],
] as const;
type FileElement = BoardElement & {
  widget: Extract<NonNullable<BoardElement['widget']>, { kind: 'file' }>;
};
const endpoint = (id: string) => '/workspace/' + id + '/files';
const params = (invite?: string) => ({ invite });
async function preparePreviews(
  boardId: string,
  assetId: string,
  invite: string | undefined,
  file: File | undefined,
  revision: 0 | 1,
  progress: (value: number) => void
) {
  const url = endpoint(boardId) + '/' + assetId;
  let total = 0,
    width = 280,
    height = 112;
  const storePage: Parameters<typeof makePreviews>[1] = async (page, index, count) => {
    await api.put(
      url + '/pages/' + index,
      { content: page.jpeg },
      { params: { invite, revision } }
    );
    if (index === 0) {
      width = 320;
      height = (320 * page.height) / page.width;
    }
    total = count;
    progress(Math.round((100 * (index + 1)) / count));
  };
  if (revision === 1) {
    let pdf: Blob;
    try {
      pdf = (
        await api.post<Blob>(
          url + '/word-preview',
          {},
          {
            params: { invite },
            responseType: 'blob',
            timeout: 85000,
          }
        )
      ).data;
    } catch (error) {
      if (isAxiosError(error) && error.response?.data instanceof Blob) {
        const details = await error.response.data
          .text()
          .then(JSON.parse)
          .catch(() => null);
        if (typeof details?.error === 'string') throw new Error(details.error);
      }
      throw error;
    }
    await renderPdfPages(pdf, storePage);
  } else if (file) await makePreviews(file, storePage);
  return { total, width, height };
}
async function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('Не удалось прочитать файл'));
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.readAsDataURL(file);
  });
}
export async function insertFile(
  file: File,
  boardId: string,
  user: string,
  commit: Commit,
  invite: string | undefined,
  progress: (value: number | null) => void
) {
  if (file.size > 10 * 1024 * 1024) {
    toast.error('Файл должен быть не больше 10 МБ');
    return false;
  }
  progress(0);
  try {
    const mime = mimeFor(file);
    const { stem, extension } = splitAttachmentName(file.name);
    const title = stem.slice(0, 200 - extension.length) + extension;
    const { data } = await api.post<{ id: string }>(
      endpoint(boardId),
      { name: title, mime, content: await encode(file) },
      {
        params: params(invite),
        onUploadProgress: (event) => progress(Math.round((event.progress || 0) * 50)),
      }
    );
    const revision = /\.docx$/i.test(file.name) ? 1 : 0;
    let dimensions = { total: 0, width: 280, height: 112 };
    let previewError: string | undefined;
    try {
      dimensions = await preparePreviews(boardId, data.id, invite, file, revision, (value) =>
        progress(50 + Math.round(value / 2))
      );
    } catch (error) {
      previewError = getErrorMessage(error).slice(0, 175) || 'Предпросмотр недоступен';
      toast.info(previewError + '. Оригинал сохранён.');
    }
    const { total, width, height } = dimensions;
    const s = state(),
      p = world({ x: innerWidth * 0.45, y: innerHeight * 0.34 }, s.viewport);
    const widget = {
      kind: 'file' as const,
      assetId: data.id,
      title,
      mime,
      total,
      page: 0,
      preview: total > 0,
      bookmark: false,
      previewRevision: total && revision === 1 ? (1 as const) : undefined,
      previewError,
    };
    const element = { ...baseElement(p, user, 'widget'), widget, width, height };
    if (!commit({ add: [element] })) return false;
    s.setTool('select');
    s.setSelected(element.id);
    return true;
  } catch (err) {
    toast.error(getErrorMessage(err));
    return false;
  } finally {
    progress(null);
  }
}
async function fetchPage(
  boardId: string,
  assetId: string,
  page: number,
  invite?: string,
  signal?: AbortSignal,
  revision?: 1
) {
  return (
    await api.get<Blob>(endpoint(boardId) + '/' + assetId + '/pages/' + page, {
      params: { invite, revision },
      responseType: 'blob',
      signal,
    })
  ).data;
}
export async function embedFilePreviews(
  elements: BoardElement[],
  boardId: string,
  invite?: string,
  signal?: AbortSignal
) {
  const resolved = [...elements];
  for (let offset = 0; offset < resolved.length; offset += 6) {
    await Promise.all(
      resolved.slice(offset, offset + 6).map(async (el, i) => {
        const file = el.widget;
        if (file?.kind !== 'file' || !file.preview || !file.total) return;
        const blob = await fetchPage(
          boardId,
          file.assetId,
          file.page,
          invite,
          signal,
          file.previewRevision
        );
        const imageUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        resolved[offset + i] = { ...el, type: 'image', imageUrl, widget: undefined };
      })
    );
  }
  return resolved;
}
export function FilePreviews({ boardId, invite }: { boardId: string; invite?: string }) {
  const elements = useBoardStore((s) => s.elements),
    view = useBoardStore((s) => s.viewport);
  return (
    <div className="file-previews">
      {[...elements.values()].flatMap((el) => {
        const f = el.widget;
        if (f?.kind !== 'file' || !f.preview || !f.total) return [];
        const parent = el.frameId && elements.get(el.frameId)?.widget;
        if (parent && parent.kind === 'frame' && parent.hidden) return [];
        const p = screen(el, view),
          w = (el.width ?? 280) * view.scale,
          h = (el.height ?? 110) * view.scale;
        if (!el.rotation && (p.x + w < 0 || p.y + h < 0 || p.x > innerWidth || p.y > innerHeight))
          return [];
        return [
          <FilePage
            key={el.id}
            boardId={boardId}
            invite={invite}
            el={{ ...el, widget: f }}
            style={{
              left: p.x,
              top: p.y,
              width: w,
              height: h,
              transform: 'rotate(' + (el.rotation ?? 0) + 'deg)',
              transformOrigin: 'top left',
            }}
          />,
        ];
      })}
    </div>
  );
}
function FilePage({
  el,
  boardId,
  invite,
  style,
}: {
  el: FileElement;
  boardId: string;
  invite?: string;
  style: React.CSSProperties;
}) {
  const [url, setUrl] = useState('');
  const { assetId, page, previewRevision } = el.widget;
  useEffect(() => {
    const controller = new AbortController();
    let href = '';
    setUrl('');
    void fetchPage(boardId, assetId, page, invite, controller.signal, previewRevision)
      .then((blob) => {
        if (!controller.signal.aborted) {
          href = URL.createObjectURL(blob);
          setUrl(href);
        }
      })
      .catch(() => {});
    return () => {
      controller.abort();
      if (href) URL.revokeObjectURL(href);
    };
  }, [assetId, boardId, invite, page, previewRevision]);
  return url ? <img className="file-preview" alt="" style={style} src={url} /> : null;
}
function FileNameField({
  name,
  editable,
  onSave,
}: {
  name: string;
  editable: boolean;
  onSave: (name: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    button = useRef<HTMLButtonElement>(null);
  const editing = draft !== undefined;
  const { stem, extension: ext } = splitAttachmentName(name);
  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [editing]);
  const finish = () => {
    setDraft(undefined);
    setError('');
    requestAnimationFrame(() => button.current?.focus());
  };
  if (!editing)
    return (
      <button ref={button} title={name} disabled={!editable} onClick={() => setDraft(stem)}>
        <FileText size={17} />
        <span className="file-caption">{name}</span>
      </button>
    );
  return (
    <form
      className="file-rename"
      onSubmit={async (event) => {
        event.preventDefault();
        const next = draft.trim();
        if (!next) {
          setError('Введите название файла');
          return;
        }
        setBusy(true);
        setError('');
        try {
          await onSave(next);
          finish();
        } catch (error) {
          setError(getErrorMessage(error));
        } finally {
          setBusy(false);
        }
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' && !busy) {
          event.preventDefault();
          finish();
        }
      }}
    >
      <div className="file-name-control">
        <FileText size={17} />
        <input
          ref={input}
          aria-label="Название файла"
          value={draft}
          maxLength={200 - ext.length}
          aria-invalid={!!error}
          disabled={busy || !editable}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
        {ext && <small>{ext}</small>}
      </div>
      <button
        aria-label="Сохранить название"
        title="Сохранить название"
        disabled={busy || !editable}
      >
        <Check size={18} />
      </button>
      <button
        aria-label="Отменить переименование"
        title="Отменить переименование"
        type="button"
        disabled={busy}
        onClick={finish}
      >
        <X size={18} />
      </button>
      {error && (
        <div className="file-name-error" role="alert">
          {error}
        </div>
      )}
    </form>
  );
}

function ReaderPage({
  el,
  boardId,
  invite,
  index,
  onSelect,
  selected,
}: {
  el: FileElement;
  boardId: string;
  invite?: string;
  index: number;
  onSelect: () => void;
  selected?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, show] = useState(false);
  useEffect(() => {
    if (visible || !ref.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) show(true);
      },
      { rootMargin: '240px' }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visible]);
  return (
    <button
      ref={ref}
      className="reader-page"
      onClick={onSelect}
      type="button"
      aria-current={selected ? 'page' : undefined}
      aria-label={'Открыть страницу ' + (index + 1)}
    >
      <div style={{ aspectRatio: (el.width ?? 320) + ' / ' + (el.height ?? 420) }}>
        {visible && (
          <FilePage
            el={{ ...el, widget: { ...el.widget, page: index } }}
            boardId={boardId}
            invite={invite}
            style={{ inset: 0, width: '100%', height: '100%' }}
          />
        )}
      </div>
      <span>
        {index + 1} из {el.widget.total}
      </span>
    </button>
  );
}
export function FileBar({
  el,
  boardId,
  invite,
  user,
  commit,
  canDownload,
  onMenu,
}: {
  el: FileElement;
  boardId: string;
  invite?: string;
  user: string;
  commit: Commit;
  canDownload: boolean;
  onMenu: (p: { x: number; y: number }) => void;
}) {
  const view = useBoardStore((s) => s.viewport);
  const f = el.widget,
    bar = useRef<HTMLDivElement>(null);
  const box = bounds(el);
  const anchor = useCallback(() => {
    const a = screen(box, view),
      b = screen({ x: box.x + box.width, y: box.y + box.height }, view);
    return { left: a.x, top: a.y, right: b.x, bottom: b.y };
  }, [box, view]);
  useAnchoredPanel(bar, anchor, 'above');
  const [busy, setBusy] = useState(''),
    [media, setMedia] = useState(''),
    [reader, showReader] = useState(false),
    [readPage, setReadPage] = useState(f.page);
  const word =
    /\.docx$/i.test(f.title) ||
    f.mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  async function changeAttachment(payload: unknown) {
    const { data } = await api.patch<{ element: FileElement }>(
      endpoint(boardId) + '/' + f.assetId + '/objects/' + el.id,
      payload,
      { params: { invite } }
    );
    const current = state().elements.get(el.id);
    if (current && current.version <= data.element.version)
      state().applyRemoteOperation({ type: 'update', element: data.element });
  }
  async function refreshWord() {
    setBusy('Подготовка…');
    try {
      const dim = await preparePreviews(boardId, f.assetId, invite, undefined, 1, (value) =>
        setBusy(value + '%')
      );
      await changeAttachment({
        action: 'refresh',
        total: dim.total,
        ratio: dim.height / dim.width,
      });
      toast.success('Предпросмотр обновлён');
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy('');
    }
  }
  const playable = /^(audio|video|image)\//i.test(f.mime);
  const edit = editable(el, user) && !el.locked;
  const oldMedia = useRef('');
  useEffect(
    () => () => {
      if (oldMedia.current) URL.revokeObjectURL(oldMedia.current);
    },
    []
  );
  const set = (patch: Partial<FileElement['widget']>) =>
    commit({ update: [{ ...el, widget: { ...f, ...patch } }] });
  const go = (page: number) => {
    if (Number.isInteger(page)) set({ page: Math.max(0, Math.min(f.total - 1, page)) });
  };
  async function original(play = false) {
    try {
      const data = (
        await api.get<Blob>(endpoint(boardId) + '/' + f.assetId, {
          responseType: 'blob',
          params: { ...params(invite), play: play ? '1' : undefined },
        })
      ).data;
      if (play) {
        if (oldMedia.current) URL.revokeObjectURL(oldMedia.current);
        const url = URL.createObjectURL(data);
        oldMedia.current = url;
        setMedia(url);
      } else {
        const { stem, extension } = splitAttachmentName(f.title);
        downloadBlob(data, stem, extension.slice(1));
      }
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  }
  async function extract() {
    setBusy('0 / ' + f.total);
    try {
      const pages: { width: number; height: number }[] = [];
      for (let page = 0; page < f.total; page++) {
        const blob = await fetchPage(
          boardId,
          f.assetId,
          page,
          invite,
          undefined,
          f.previewRevision
        );
        const bitmap = await createImageBitmap(blob),
          width = 260,
          height = (width * bitmap.height) / bitmap.width;
        bitmap.close();
        pages.push({ width, height });
        setBusy(page + 1 + ' / ' + f.total);
      }
      const { stem, extension } = splitAttachmentName(f.title);
      let y = el.y;
      const add: BoardElement[] = [];
      for (let start = 0; start < pages.length; start += 8) {
        const row = pages.slice(start, start + 8);
        row.forEach(({ width, height }, column) => {
          const page = start + column;
          add.push({
            ...el,
            id: crypto.randomUUID(),
            createdBy: user,
            locked: false,
            frameId: '',
            rotation: 0,
            x: el.x + (el.width ?? 280) + 40 + column * (width + 28),
            y,
            width,
            height,
            widget: {
              ...f,
              title: stem.slice(0, 194 - extension.length) + ' · ' + (page + 1) + extension,
              page,
              preview: true,
              extracted: true,
            },
          });
        });
        y += Math.max(...row.map((page) => page.height)) + 28;
      }
      if (commit({ add })) state().setSelectedIds(add.map((e) => e.id));
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy('');
    }
  }
  return (
    <div ref={bar} className="widget-bar file-bar">
      <FileNameField
        name={f.title}
        editable={edit}
        onSave={(name) => changeAttachment({ action: 'rename', name })}
      />
      {f.previewError && (
        <span className="file-preview-error" role="status" title={f.previewError}>
          Превью недоступно · {f.previewError}
        </span>
      )}
      <button aria-label="Скачать оригинал" disabled={!canDownload} onClick={() => void original()}>
        <Download size={17} />
      </button>
      <button disabled={!edit} aria-pressed={!f.preview} onClick={() => set({ preview: false })}>
        Ярлык
      </button>
      <button
        disabled={!edit || !f.total}
        aria-pressed={f.preview}
        onClick={() => set({ preview: true })}
      >
        Превью
      </button>
      {!!f.total && !f.extracted && (
        <>
          <button
            aria-label="Предыдущая страница"
            disabled={!edit || f.page === 0}
            onClick={() => go(f.page - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <input
            key={f.page}
            type="number"
            aria-label="Номер страницы"
            defaultValue={f.page + 1}
            min={1}
            max={f.total}
            disabled={!edit}
            onBlur={(e) => go(Number(e.target.value) - 1)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          <span>из {f.total}</span>
          <button
            aria-label="Следующая страница"
            disabled={!edit || f.page + 1 >= f.total}
            onClick={() => go(f.page + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </>
      )}
      {f.total > 1 && !f.extracted && (
        <button
          title="Все страницы"
          onClick={() => {
            setReadPage(f.page);
            showReader(true);
          }}
        >
          Все страницы
        </button>
      )}
      {word && !f.previewRevision && !f.extracted && edit && (
        <button
          title="Обновить превью Word"
          aria-label="Обновить превью Word"
          disabled={!!busy}
          onClick={() => void refreshWord()}
        >
          <RefreshCw size={17} />
          {busy}
        </button>
      )}
      {reader && (
        <Dialog
          title={'Страницы · ' + f.title}
          className="file-reader"
          onClose={() => showReader(false)}
        >
          <div className="reader-pages">
            {Array.from({ length: f.total }, (_, index) => (
              <ReaderPage
                key={index}
                el={el}
                boardId={boardId}
                invite={invite}
                index={index}
                selected={index === readPage}
                onSelect={() => {
                  setReadPage(index);
                  if (edit) go(index);
                  showReader(false);
                }}
              />
            ))}
          </div>
        </Dialog>
      )}
      <button
        aria-label="Закладка"
        aria-pressed={f.bookmark}
        disabled={!edit}
        onClick={() => set({ bookmark: !f.bookmark })}
      >
        <Bookmark size={17} />
      </button>
      <button
        aria-label="Извлечь страницы"
        title="Извлечь страницы"
        disabled={!f.total || f.extracted || !edit || !!busy}
        onClick={() => void extract()}
      >
        <Layers size={17} />
        {busy}
      </button>
      <button
        aria-label={el.locked ? 'Разблокировать' : 'Заблокировать'}
        disabled={!editable(el, user)}
        onClick={() => commit({ update: [{ ...el, locked: !el.locked }] })}
      >
        {el.locked ? <Lock size={17} /> : <Unlock size={17} />}
      </button>
      <button
        aria-label="Действия с файлом"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          onMenu({ x: box.x, y: box.bottom });
        }}
      >
        <MoreHorizontal size={17} />
      </button>
      {playable && <button onClick={() => void original(true)}>Открыть файл</button>}
      {media && (
        <div className="file-media">
          {f.mime.startsWith('video/') ? (
            <video src={media} controls />
          ) : f.mime.startsWith('audio/') ? (
            <audio src={media} controls />
          ) : (
            <img src={media} alt={f.title} />
          )}
        </div>
      )}
    </div>
  );
}
