import { takeImport } from '../boardTools/importExternal';
import './BoardTools.css';
import { api } from '../api/client';
import { allows } from '../../../server/src/services/accessPolicy';
import { bounds } from '../drawing/bounds';
import { fit } from '../canvas/render';
import { contents } from '../boardTools/model';
import { createWidget, type WidgetTool } from '../boardTools/catalog';
import { WidgetBar, WidgetEditor, IconPicker } from '../boardTools/WidgetEditor';
import { Activity, type ActivityPanel } from '../boardTools/Activity';
import { Sharing, Profile, copyText } from '../boardTools/Sharing';
import { FileBar, FilePreviews, insertFile, embedFilePreviews } from '../boardTools/Files';
import { Clock, MessageSquare, NotebookPen, Share2 } from 'lucide-react';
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
  const [settingsOpen, showSettings] = useState<HTMLButtonElement|null>(null),
    [exportArgs, showExport] = useState<{
      selectionOnly?: boolean;
      area?: Rect;
      format?: 'pdf' | 'png';
    } | null>(null);
  const [widgetEditor, setWidgetEditor] = useState<string>(),
    [iconsOpen, setIconsOpen] = useState(false);
  const [share, setShare] = useState(false),
    [activity, setActivity] = useState<ActivityPanel>(null),
    [commentTarget, setCommentTarget] = useState<string>();
  const [upload, setUpload] = useState<number | null>(null);
  const role = useBoardStore((s) => s.role),
    rules = useBoardStore((s) => s.permissions),
    ready = useBoardStore((s) => s.ready);
  const viewOnly = !allows(role, 'editor'),
    canExport = allows(role, rules.export);
  const elements = useBoardStore((s) => s.elements);
  const frameJump = useRef('');
  const [areaMode, setAreaMode] = useState(false),
    [page, setPage] = useState(0),
    [menu, setMenu] = useState<Point | null>(null);
  const menuRef = useRef<HTMLDivElement>(null),
    pointer = useRef<Point | null>(null);
  const user = useAuthStore((s) => s.user),
    userId = user?.id ?? '';
  useImageInsertion(board?.id ?? '', userId, pointer, token);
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
    if (!ready || !board) return;
    const frame = new URLSearchParams(location.search).get('frame');
    const el = frame ? elements.get(frame) : undefined;
    if (el?.widget?.kind === 'frame' && frameJump.current !== board.id + el.id) {
      frameJump.current = board.id + el.id;
      state().setViewport(fit(bounds(el)));
      state().setSelected(el.id);
    }
  }, [ready, board, elements]);
  useEffect(() => {
    let active = true;
    state().resetBoard();
    pointer.current = null;
    setBoard(null);
    setError('');
    setPage(0);
    showSettings(null);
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
    if (viewOnly) return;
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
  useEffect(() => {
    if (!ready || !board || !userId) return;
    const job = takeImport(board.id);
    if (!job) return;
    if (job.structured) {
      const { elements, settings, skipped } = job.structured;
      const add = cloneSelection(elements, userId, { x: 0, y: 0 });
      if (commit({ add, settings })) {
        state().setViewport(fit(bounds(add[0])));
        toast.success(
          `Перенесено объектов: ${add.length}.` +
            (skipped.length ? ' Пропущено: ' + skipped.join(', ') : '')
        );
      }
    } else {
      void insertFile(job.file, board.id, userId, commit, token, setUpload).then((ok) => {
        if (ok) toast.info('Плоский экспорт загружен как файл');
      });
    }
  }, [ready, board, userId, commit, token]);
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
  const endpoint = '/workspace/' + board.id;
  const authExport = async () => {
    await api.get(endpoint + '/snapshot', { params: { invite: token } });
  };
  const exportWith = async (args: NonNullable<typeof exportArgs>) => {
    if (!canExport) {
      toast.error('Экспорт ограничен владельцем');
      return;
    }
    try {
      await authExport();
      showExport(args);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };
  const saveTemplate = async (frame?: BoardElement) => {
    try {
      await authExport();
      const { backupBlob } = await import('../workspace/backup'),
        { downloadBlob } = await import('../utils/export');
      const items = (frame ? contents(elements, [frame.id]) : [...elements.values()]).filter(
        (el) => el.widget?.kind !== 'file'
      );
      downloadBlob(
        backupBlob(items, settings),
        frame?.widget?.kind === 'frame' ? frame.widget.title : board.title,
        'json'
      );
      toast.success('Шаблон сохранён');
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };
  const startUpload = (file: File) =>
    void insertFile(file, board.id, userId, commit, token, setUpload);
  const widget = (id: WidgetTool) => {
    if (id === 'icon') setIconsOpen(true);
    else {
      const el = createWidget(id, userId, commit);
      if (el?.widget?.kind === 'embed') setWidgetEditor(el.id);
    }
  };
  const selected = selection(),
    modifiables = selected.filter((el) => editable(el, userId));
  const unlocked = modifiables.filter((el) => !el.locked);
  const selectedWidget = selected.length === 1 && selected[0].widget ? selected[0] : undefined;
  const frame = selectedWidget?.widget?.kind === 'frame' ? selectedWidget : undefined;
  const edited = widgetEditor ? elements.get(widgetEditor) : undefined;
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
        onActivate={(el) => {
          if (
            el.widget?.kind !== 'file' &&
            el.widget?.kind !== 'dice' &&
            el.widget?.kind !== 'flip'
          )
            setWidgetEditor(el.id);
        }}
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
          <button
            className="icon-btn"
            title="Комментарии"
            aria-label="Комментарии"
            aria-pressed={activity === 'comments'}
            onClick={() => setActivity(activity === 'comments' ? null : 'comments')}
          >
            <MessageSquare size={17} />
          </button>
          <button
            className="icon-btn board-note-action"
            title="Заметка"
            aria-label="Заметка"
            aria-pressed={activity === 'note'}
            onClick={() => setActivity(activity === 'note' ? null : 'note')}
          >
            <NotebookPen size={17} />
          </button>
          <button
            className="icon-btn"
            title="Таймер"
            aria-label="Таймер"
            aria-pressed={activity === 'timer'}
            onClick={() => setActivity(activity === 'timer' ? null : 'timer')}
          >
            <Clock size={17} />
          </button>
          <button
            className="icon-btn"
            title="Поделиться"
            aria-label="Поделиться"
            onClick={() => setShare(true)}
          >
            <Share2 size={17} />
          </button>
          <Profile />
          <AdminLink />
        </div>
      </header>
      {!viewOnly && (
        <Toolbar
          onUndo={() => replay(false)}
          onRedo={() => replay(true)}
          onClear={clear}
          canUndo={canUndo}
          canRedo={canRedo}
          onOpenSettings={showSettings}
          onInsertImage={async (file) => startUpload(file)}
          onFile={startUpload}
          onWidget={widget}
          userId={userId}
          reactionPoint={() => pointer.current}
          onExport={() => void exportWith({})}
          onImport={importBackup}
        />
      )}
      <FilePreviews boardId={board.id} invite={token} />
      {upload !== null && (
        <div className="canvas-hint" role="status">
          Загрузка и подготовка файла · {upload}%
        </div>
      )}
      {selectedWidget?.widget?.kind === 'file' ? (
        <FileBar
          key={selectedWidget.id}
          boardId={board.id}
          invite={token}
          user={userId}
          el={{ ...selectedWidget, widget: selectedWidget.widget }}
          commit={commit}
          onMenu={setMenu}
          canDownload={canExport}
        />
      ) : (
        selectedWidget && (
          <WidgetBar
            el={selectedWidget}
            userId={userId}
            commit={commit}
            activate={() => setWidgetEditor(selectedWidget.id)}
            onMenu={setMenu}
          />
        )
      )}
      {edited?.widget && (
        <WidgetEditor
          key={edited.id}
          element={edited}
          userId={userId}
          commit={commit}
          onClose={() => setWidgetEditor(undefined)}
        />
      )}
      {iconsOpen && (
        <IconPicker
          onClose={() => setIconsOpen(false)}
          onPick={(icon) => {
            createWidget('icon', userId, commit, { icon });
            setIconsOpen(false);
          }}
        />
      )}
      {share && (
        <Sharing
          boardId={board.id}
          invite={token}
          onClose={() => setShare(false)}
          onTemplate={() => void saveTemplate()}
        />
      )}
      <Activity
        boardId={board.id}
        invite={token}
        userId={userId}
        panel={activity}
        showPanel={setActivity}
        pointer={pointer}
        commentTarget={commentTarget}
        resetTarget={() => setCommentTarget(undefined)}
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
            disabled={!frame && !unlocked.some((e) => e.groupId)}
            onClick={() =>
              close(() =>
                frame && !frame.locked
                  ? commit({
                      remove: [frame],
                      update: contents(elements, [frame.id])
                        .filter((el) => el.id !== frame.id)
                        .map((el) => ({ ...el, frameId: '' })),
                    })
                  : apply({ groupId: '' })
              )
            }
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
            onClick={() =>
              close(
                () => void exportWith(frame ? { area: bounds(frame) } : { selectionOnly: true })
              )
            }
          >
            Скачать выделенное
          </button>
          {selectedWidget && (
            <button
              role="menuitem"
              onClick={() =>
                close(() => {
                  setCommentTarget(selectedWidget.id);
                  setActivity('comments');
                })
              }
            >
              Комментарий
            </button>
          )}
          {frame && (
            <>
              <button
                role="menuitem"
                onClick={() => close(() => void exportWith({ area: bounds(frame), format: 'pdf' }))}
              >
                Сохранить в PDF
              </button>
              <button
                role="menuitem"
                onClick={() =>
                  close(
                    () =>
                      void copyText(
                        location.origin +
                          (token ? '/join/' + token : '/board/' + board.id) +
                          '?frame=' +
                          encodeURIComponent(frame.id)
                      )
                  )
                }
              >
                Ссылка на фрейм
              </button>
              <button role="menuitem" onClick={() => close(() => void saveTemplate(frame))}>
                Сохранить как шаблон
              </button>
              <button
                role="menuitem"
                disabled={!isOwner}
                onClick={() =>
                  close(
                    () =>
                      void api
                        .patch(endpoint + '/cover', { frameId: frame.id })
                        .then(() => toast.success('Обложка обновлена'))
                        .catch((e) => toast.error(getErrorMessage(e)))
                  )
                }
              >
                Установить как обложку
              </button>
              <button
                role="menuitem"
                onClick={() =>
                  close(
                    () =>
                      void (async () => {
                        try {
                          await authExport();
                          const { renderPage, asBlob } = await import('../workspace/render');
                          const canvas = await renderPage(
                            await embedFilePreviews(
                              contents(elements, [frame.id]),
                              board.id,
                              token
                            ),
                            bounds(frame),
                            settings,
                            {
                              format: 'png',
                              scope: 'area',
                              page: 0,
                              scale: 2,
                              quality: 1,
                              background: true,
                              grid: false,
                              transparent: false,
                              paper: 'A4',
                              landscape: false,
                              margin: 0,
                              customWidth: 210,
                              customHeight: 297,
                              split: false,
                              editable: false,
                            }
                          );
                          await navigator.clipboard.write([
                            new ClipboardItem({ 'image/png': await asBlob(canvas) }),
                          ]);
                          toast.success('PNG скопирован');
                        } catch (e) {
                          toast.error(getErrorMessage(e));
                        }
                      })()
                  )
                }
              >
                Копировать как PNG
              </button>
              <button
                role="menuitem"
                onClick={() =>
                  close(() =>
                    toast.info(
                      `${Math.round(frame.width ?? 0)} × ${Math.round(frame.height ?? 0)} · объектов: ${contents(elements, [frame.id]).length - 1}`
                    )
                  )
                }
              >
                Информация об объекте
              </button>
            </>
          )}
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
          anchor={settingsOpen}
          page={page}
          onClose={() => showSettings(null)}
          onSave={(settings) => {
            commit({ settings });
          }}
          onPage={travel}
        />
      )}
      {exportArgs && canExport && (
        <Suspense fallback={<div className="canvas-hint">Открываем экспорт…</div>}>
          <ExportDialog
            boardId={board.id}
            invite={token}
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
