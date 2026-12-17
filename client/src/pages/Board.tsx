import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Copy, Layers, Lock, Unlock } from 'lucide-react';
import { getBoard, getBoardByInvite } from '../api/boards';
import { getErrorMessage } from '../api/client';
import { useAuthStore } from '../store/auth';
import { useBoardStore } from '../store/board';
import { useSocket } from '../hooks/useSocket';
import { useBoardSync } from '../hooks/useBoardSync';
import { useHotkeys } from '../hooks/useHotkeys';
import { useImageInsertion } from '../hooks/useImageInsertion';
import { useBoardClipboard } from '../hooks/useBoardClipboard';
import { Whiteboard } from '../components/Whiteboard';
import { Toolbar } from '../components/Toolbar';
import { ParticipantsPanel } from '../components/ParticipantsPanel';
import { ConnectionIndicator } from '../components/ConnectionIndicator';
import { AdminLink } from '../components/AdminLink';
import { BoardSettings } from '../components/BoardSettings';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { toast } from '../components/Toasts';
import { createCommit, editable, selection, state } from '../canvas/edit';
import { Navigation, goToPage } from '../canvas/Navigation';
import { cloneSelection } from '../utils/clipboard';
import type { Board as BoardType, BoardElement } from '../types';
import type { Point } from '../utils/drawing';
import type { Rect } from '../workspace/settings';
import './Board.css';

const ExportDialog = lazy(() =>
  import('../workspace/ExportDialog').then((m) => ({ default: m.ExportDialog }))
);
export default function Board() {
  const { id, token } = useParams();
  const [board, setBoard] = useState<BoardType | null>(null),
    [error, setError] = useState('');
  const [settingsOpen, showSettings] = useState(false),
    [exportArgs, showExport] = useState<{ selectionOnly?: boolean; area?: Rect } | null>(null);
  const [areaMode, setAreaMode] = useState(false),
    [page, setPage] = useState(0),
    [menu, setMenu] = useState<Point | null>(null);
  const menuRef = useRef<HTMLDivElement>(null),
    pointer = useRef<Point | null>(null);
  const user = useAuthStore((s) => s.user),
    userId = user?.id ?? '';
  const insertImage = useImageInsertion(board?.id ?? '', userId, pointer, token);
  useSocket();
  const { sendOperation, sendCursor } = useBoardSync(board?.id ?? '', token);
  const clipboard = useBoardClipboard(board?.id ?? '', userId, pointer, sendOperation);
  const commit = useMemo(() => createCommit(userId, sendOperation), [userId, sendOperation]);
  const canUndo = useBoardStore((s) => s.history.length > 0),
    canRedo = useBoardStore((s) => s.future.length > 0);
  const isOwner = useBoardStore((s) => s.isOwner),
    theme = useBoardStore((s) => s.personal.theme);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const settings = useBoardStore((s) => s.settings);
  useEffect(() => {
    let active = true;
    state().resetBoard();
    pointer.current = null;
    setBoard(null);
    setError('');
    setPage(0);
    showSettings(false);
    showExport(null);
    setMenu(null);
    setAreaMode(false);
    const load = token ? getBoardByInvite(token) : getBoard(id!);
    void load
      .then((data) => {
        if (active) setBoard(data);
      })
      .catch((e) => {
        if (active) setError(getErrorMessage(e));
      });
    return () => {
      active = false;
      state().resetBoard();
    };
  }, [id, token]);
  useEffect(() => {
    if (userId) state().loadPersonal(userId);
  }, [userId]);
  useEffect(() => {
    if (!menu) return;
    const dismiss = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('pointerdown', dismiss);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('keydown', key);
    };
  }, [menu]);
  const travel = (index: number) => {
    index = Math.max(0, Math.min(state().settings.pages - 1, index));
    setPage(index);
    goToPage(index);
  };
  const replay = (redo: boolean) => {
    const s = state();
    if (!s.ready || s.connection !== 'connected') {
      toast.error('Дождитесь подключения к доске');
      return;
    }
    (redo ? s.redo() : s.undo()).forEach((op) =>
      sendOperation(op.type === 'remove' ? { ...op, createdBy: userId } : op)
    );
  };
  useHotkeys(
    () => replay(false),
    () => replay(true)
  );
  const clear = () => {
    if (!state().isOwner || !confirm('Очистить доску? Действие можно отменить.')) return;
    commit({ remove: [...state().elements.values()] });
  };
  async function importBackup(file: File) {
    try {
      const { readBackup } = await import('../workspace/backup');
      const backup = await readBackup(file);
      if (!confirm('Добавить объекты из файла к текущей доске?')) return;
      const add = cloneSelection(backup.elements, userId, { x: 0, y: 0 });
      if (commit({ add, settings: state().isOwner ? backup.settings : undefined })) {
        state().setTool('select');
        state().setSelectedIds(add.map((el) => el.id));
        toast.success('Копия доски импортирована');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Не удалось прочитать файл');
    }
  }
  if (error)
    return (
      <main className="board-message">
        <h1>Не удалось открыть доску</h1>
        <p>{error}</p>
        <Link to="/" className="btn-secondary">
          К моим доскам
        </Link>
      </main>
    );
  if (!board || !user)
    return (
      <div className="board-message" role="status">
        Загрузка доски…
      </div>
    );
  const selected = selection(),
    modifiables = selected.filter((el) => editable(el, userId));
  const unlocked = modifiables.filter((el) => !el.locked);
  const apply = (patch: Partial<BoardElement>) =>
    commit({ update: unlocked.map((el) => ({ ...el, ...patch })) });
  const close = (action: () => void) => {
    setMenu(null);
    action();
  };
  return (
    <main className="board-container" data-theme={theme}>
      <Whiteboard
        userId={userId}
        commit={commit}
        sendCursor={sendCursor}
        onPointerPosition={(p) => {
          pointer.current = p;
        }}
        onMenu={(at) => setMenu(at)}
        selectingArea={areaMode}
        onArea={(area) => {
          setAreaMode(false);
          showExport(area ? { area } : {});
        }}
      />
      <header className="board-topbar">
        <div className="board-titlebar">
          <Link to="/" className="icon-btn" aria-label="Мои доски" title="Мои доски">
            <ArrowLeft size={18} />
          </Link>
          <span className="title" title={board.title}>
            {board.title}
          </span>
        </div>
        <div className="board-actions">
          <button
            className="btn-secondary board-duplicate"
            aria-label="Дублировать"
            title="Дублировать · Ctrl/Cmd+D"
            disabled={!selectedIds.length}
            onClick={clipboard.duplicate}
          >
            <Copy size={17} />
          </button>
          <ConnectionIndicator />
          <ParticipantsPanel />
          <AdminLink />
        </div>
      </header>
      <Toolbar
        onUndo={() => replay(false)}
        onRedo={() => replay(true)}
        onClear={clear}
        canUndo={canUndo}
        canRedo={canRedo}
        onOpenSettings={() => showSettings(true)}
        onInsertImage={insertImage}
        onExport={() => showExport({})}
        onImport={importBackup}
      />
      <PropertiesPanel userId={userId} commit={commit} />
      <Navigation page={Math.min(settings.pages - 1, page)} onPage={travel} />
      {menu && (
        <div
          ref={menuRef}
          className="board-context"
          role="menu"
          aria-label="Действия с объектами"
          style={{
            left: Math.max(8, Math.min(menu.x, innerWidth - 222)),
            top: Math.max(8, Math.min(menu.y, innerHeight - Math.min(530, innerHeight * 0.72) - 8)),
          }}
        >
          <button
            role="menuitem"
            disabled={!selected.length}
            onClick={() => close(() => void clipboard.copySelection())}
          >
            Копировать
          </button>
          <button role="menuitem" onClick={() => close(() => void clipboard.pasteSelection(menu))}>
            Вставить
          </button>
          <button
            role="menuitem"
            disabled={!selected.length}
            onClick={() => close(clipboard.duplicate)}
          >
            Дублировать
          </button>
          <button
            role="menuitem"
            disabled={unlocked.length < 2}
            onClick={() => close(() => apply({ groupId: crypto.randomUUID() }))}
          >
            Группировать
          </button>
          <button
            role="menuitem"
            disabled={!unlocked.some((e) => e.groupId)}
            onClick={() => close(() => apply({ groupId: '' }))}
          >
            Разгруппировать
          </button>
          <button
            role="menuitem"
            disabled={!modifiables.length}
            onClick={() =>
              close(() =>
                commit({
                  update: modifiables.map((el) => ({
                    ...el,
                    locked: !modifiables.every((e) => e.locked),
                  })),
                })
              )
            }
          >
            {modifiables.length && modifiables.every((el) => el.locked) ? (
              <>
                <Unlock size={15} />
                Разблокировать
              </>
            ) : (
              <>
                <Lock size={15} />
                Заблокировать
              </>
            )}
          </button>
          {(
            [
              ['На передний план', () => 1],
              ['Выше', (z: number) => Math.max(1, z - 0.25)],
              ['Ниже', (z: number) => Math.min(10, z + 0.25)],
              ['На задний план', () => 10],
            ] as const
          ).map(([label, layer]) => (
            <button
              role="menuitem"
              key={label}
              disabled={!unlocked.length}
              onClick={() =>
                close(() =>
                  commit({
                    update: unlocked.map((el) => ({ ...el, zIndex: layer(el.zIndex ?? 5) })),
                  })
                )
              }
            >
              <Layers size={15} />
              {label}
            </button>
          ))}
          <button
            role="menuitem"
            disabled={!selected.length}
            onClick={() => close(() => showExport({ selectionOnly: true }))}
          >
            Скачать выделенное
          </button>
          <button
            role="menuitem"
            disabled={!unlocked.length}
            onClick={() => close(() => commit({ remove: unlocked }))}
          >
            Удалить
          </button>
        </div>
      )}
      {settingsOpen && (
        <BoardSettings
          page={page}
          onClose={() => showSettings(false)}
          onSave={(settings) => {
            commit({ settings });
          }}
          onPage={travel}
        />
      )}
      {exportArgs && (
        <Suspense fallback={<div className="canvas-hint">Открываем экспорт…</div>}>
          <ExportDialog
            title={board.title}
            page={page}
            {...exportArgs}
            onClose={() => showExport(null)}
            selectArea={() => {
              showExport(null);
              setAreaMode(true);
            }}
          />
        </Suspense>
      )}
    </main>
  );
}
