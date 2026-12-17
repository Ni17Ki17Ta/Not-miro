import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Layers,
  Lock,
  MoreHorizontal,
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
import { mimeFor, makePreviews } from './previews';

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
    const { data } = await api.post<{ id: string }>(
      endpoint(boardId),
      { name: file.name.slice(0, 200), mime, content: await encode(file) },
      {
        params: params(invite),
        onUploadProgress: (event) => progress(Math.round((event.progress || 0) * 50)),
      }
    );
    let total = 0,
      width = 280,
      height = 112;
    try {
      await makePreviews(file, async (page, i, count) => {
        await api.put(
          endpoint(boardId) + '/' + data.id + '/pages/' + i,
          { content: page.jpeg },
          { params: params(invite) }
        );
        total++;
        if (i === 0) {
          width = 320;
          height = (320 * page.height) / page.width;
        }
        progress(Math.round(50 + (50 * total) / count));
      });
    } catch (error) {
      toast.info(
        (error instanceof Error ? error.message : 'Предпросмотр недоступен') +
          '. Оригинал сохранён.'
      );
    }
    const s = state(),
      p = world({ x: innerWidth * 0.45, y: innerHeight * 0.34 }, s.viewport);
    const widget = {
      kind: 'file' as const,
      assetId: data.id,
      title: file.name.slice(0, 200),
      mime,
      total,
      page: 0,
      preview: total > 0,
      bookmark: false,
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
  signal?: AbortSignal
) {
  return (
    await api.get<Blob>(endpoint(boardId) + '/' + assetId + '/pages/' + page, {
      params: params(invite),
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
        const blob = await fetchPage(boardId, file.assetId, file.page, invite, signal);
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
  const { assetId, page } = el.widget;
  useEffect(() => {
    const controller = new AbortController();
    let href = '';
    setUrl('');
    void fetchPage(boardId, assetId, page, invite, controller.signal)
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
  }, [assetId, boardId, invite, page]);
  return url ? <img className="file-preview" alt="" style={style} src={url} /> : null;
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
  const view = useBoardStore((s) => s.viewport),
    point = screen(el, view),
    f = el.widget;
  const [busy, setBusy] = useState(''),
    [media, setMedia] = useState('');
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
        const name = f.title;
        const i = name.lastIndexOf('.');
        downloadBlob(data, i > 0 ? name.slice(0, i) : name, i > 0 ? name.slice(i + 1) : 'bin');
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
        const blob = await fetchPage(boardId, f.assetId, page, invite);
        const bitmap = await createImageBitmap(blob),
          width = 260,
          height = (width * bitmap.height) / bitmap.width;
        bitmap.close();
        pages.push({ width, height });
        setBusy(page + 1 + ' / ' + f.total);
      }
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
              title: f.title.slice(0, 190) + ' · ' + (page + 1),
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
    <div
      className="widget-bar file-bar"
      style={{
        left: Math.max(12, Math.min(point.x, innerWidth - 350)),
        top: Math.max(64, Math.min(point.y - 52, innerHeight - 100)),
      }}
    >
      <button
        title={f.title}
        disabled={!edit}
        onClick={() => {
          const title = prompt('Название файла', f.title);
          if (title?.trim()) set({ title: title.trim().slice(0, 200) });
        }}
      >
        <FileText size={17} />
        <span className="file-caption">{f.title}</span>
      </button>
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
