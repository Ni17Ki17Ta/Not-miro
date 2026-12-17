import { drawObjects } from '../canvas/render';
import { bounds } from '../drawing';
import { ImportDialog } from '../boardTools/ImportDialog';
import { Profile } from '../boardTools/Sharing';
import './BoardTools.css';
import { ArrowUpRight, LogOut, Plus, Trash2, RotateCw, Link2, LayoutPanelTop, Pencil } from 'lucide-react';
import { Brand, IdeaSketch } from '../components/Brand';
import './Dashboard.css';
import { useState, useEffect, useRef, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import {
  getMyBoards,
  createBoard,
  deleteBoard,
  updateBoard,
  regenerateInvite,
  buildInviteUrl,
} from '../api/boards';
import { logout } from '../api/auth';
import { api, getErrorMessage } from '../api/client';
import { toast } from '../components/Toasts';
import type { BoardElement, BoardListItem } from '../types';
import { AdminLink } from '../components/AdminLink';

function BoardCover({ id }: { id: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [present, setPresent] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void api
      .get<{ frame?: BoardElement; elements: BoardElement[] }>('/workspace/' + id + '/cover', {
        signal: controller.signal,
      })
      .then(({ data }) => {
        const target = canvas.current,
          ctx = target?.getContext('2d');
        if (!data.frame || !target || !ctx || controller.signal.aborted) return;
        const box = bounds(data.frame);
        const scale = Math.min(116 / Math.max(1, box.width), 68 / Math.max(1, box.height));
        const view = {
          scale,
          x: target.width / 2 - (box.x + box.width / 2) * scale,
          y: target.height / 2 - (box.y + box.height / 2) * scale,
        };
        const paint = () => {
          if (controller.signal.aborted) return;
          ctx.clearRect(0, 0, target.width, target.height);
          drawObjects(ctx, data.elements, view, target.width, target.height, paint);
        };
        setPresent(true);
        paint();
      })
      .catch(() => {});
    return () => controller.abort();
  }, [id]);
  return (
    <div className={'card-cover' + (present ? ' card-cover-frame' : '')}>
      <canvas
        ref={canvas}
        hidden={!present}
        width={124}
        height={76}
        aria-label="Обложка из фрейма"
      />
      {!present && <LayoutPanelTop size={23} />}
    </div>
  );
}

export default function Dashboard() {
  const [importOpen, setImportOpen] = useState(false);
  const [boards, setBoards] = useState<BoardListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [action, setAction] = useState<{ kind: 'delete' | 'regenerate' | 'rename'; board: BoardListItem } | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (action) dialog.current?.showModal();
    else dialog.current?.close();
  }, [action]);

  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const clearAuth = useAuthStore((s) => s.clearAuth);

  const loadBoards = async () => {
    try {
      const list = await getMyBoards();
      setBoards(list);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBoards();
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      const board = await createBoard(title.trim());
      setTitle('');
      toast.success(`Доска «${board.title}» создана`);
      navigate(`/board/${board.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleInvite = async (board: BoardListItem) => {
    try {
      await navigator.clipboard.writeText(buildInviteUrl(board.inviteToken));
      toast.success('Ссылка-приглашение скопирована в буфер');
    } catch {
      window.prompt('Скопируйте ссылку:', buildInviteUrl(board.inviteToken));
    }
  };

  const handleRegenerate = async (board: BoardListItem) => {
    setBusyId(board.id);
    try {
      const res = await regenerateInvite(board.id);
      setBoards((prev) =>
        prev.map((b) =>
          b.id === board.id ? { ...b, inviteToken: res.inviteToken } : b,
        ),
      );
      toast.success('Новая ссылка сгенерирована');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (board: BoardListItem) => {
    setBusyId(board.id);
    try {
      await deleteBoard(board.id);
      setBoards((prev) => prev.filter((b) => b.id !== board.id));
      toast.success('Доска удалена');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // Игнорируем
    }
    clearAuth();
    navigate('/login', { replace: true });
  };

  const confirm = async (e: FormEvent) => {
    e.preventDefault();
    if (!action || busyId) return;
    const { board, kind } = action;
    if (kind === 'delete') await handleDelete(board);
    if (kind === 'regenerate') await handleRegenerate(board);
    if (kind === 'rename') {
      if (!newTitle.trim()) return;
      setBusyId(board.id);
      try {
        const updated = await updateBoard(board.id, { title: newTitle.trim() });
        setBoards((items) => items.map((item) => item.id === board.id ? { ...item, ...updated } : item));
      } catch (error) {
        toast.error(getErrorMessage(error));
      } finally {
        setBusyId(null);
      }
    }
    setAction(null);
  };

  return <main className="dashboard">
    {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
    <div className="dashboard-wrap">
      <header className="dashboard-header">
        <Brand />
        <div className="dashboard-account">
          <span>{user?.name}</span>
          <button className="btn-secondary" onClick={() => setImportOpen(true)}>Импорт доски</button>
          <Profile />
          <AdminLink />
          <button onClick={handleLogout} aria-label="Выйти" title="Выйти" className="icon-btn"><LogOut size={18}/></button>
        </div>
      </header>
      <div className="studio">
        <div className="studio-copy">
          <h1>Мои доски</h1>
          <form className="create-board-form" onSubmit={handleCreate}>
            <input type="text" placeholder="Название новой доски" aria-label="Название новой доски" value={title}
              onChange={(e) => setTitle(e.target.value)} maxLength={200} disabled={creating} />
            <button type="submit" className="btn-primary" disabled={creating || !title.trim()}>
              {creating ? <span className="spinner"/> : <Plus size={19}/>}Создать
            </button>
          </form>
        </div>
        <IdeaSketch/>
      </div>
      {loading ? <p className="empty-state">Загрузка досок…</p> : boards.length === 0 ?
        <div className="empty-state"><LayoutPanelTop size={32}/><h2>Пока нет досок</h2><p>Введите название выше и создайте первую доску.</p></div> :
        <section className="boards-grid" aria-label="Ваши доски">
          {boards.map((board) => (
            <article key={board.id} className="board-card">
              <Link to={`/board/${board.id}`} aria-label={`Открыть доску «${board.title}»`} className="board-card-link">
                {board.coverFrameId ? <BoardCover id={board.id} /> : <div className="card-cover"><LayoutPanelTop size={23}/></div>}
                <ArrowUpRight size={20} />
                <h2 title={board.title}>{board.title}</h2>
                <p>Обновлено {new Date(board.updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
              </Link>
              {board.isOwner !== false && <div className="card-actions">
                <button onClick={() => handleInvite(board)} className="invite-button" title="Скопировать ссылку-приглашение"><Link2 size={17}/>Пригласить</button>
                <button onClick={() => setAction({kind: 'regenerate', board})} className="icon-btn" disabled={busyId === board.id}
                  aria-label="Обновить ссылку" title="Обновить ссылку"><RotateCw size={17}/></button>
                <button onClick={() => { setNewTitle(board.title); setAction({kind: 'rename', board}); }} className="icon-btn"
                  aria-label="Переименовать доску" title="Переименовать доску"><Pencil size={17}/></button>
                <button onClick={() => setAction({kind: 'delete', board})} disabled={busyId === board.id} className="icon-btn remove-board"
                  aria-label="Удалить доску" title="Удалить доску"><Trash2 size={17}/></button>
              </div>}
            </article>
          ))}
        </section>}
    </div>
    <dialog ref={dialog} aria-labelledby="dashboard-confirm" className="dashboard-confirm"
      onCancel={(event) => { event.preventDefault(); if (!busyId) setAction(null); }}>
      {action && <form onSubmit={confirm}>
        <h2 id="dashboard-confirm">{action.kind === 'delete' ? 'Удалить доску?' : action.kind === 'rename' ? 'Переименовать доску' : 'Обновить приглашение?'}</h2>
        {action.kind === 'rename' ? <input autoFocus aria-label="Новое название" required maxLength={200} disabled={!!busyId}
          value={newTitle} onChange={(e) => setNewTitle(e.target.value)} /> : <p>{action.kind === 'delete'
            ? `Доска «${action.board.title}» и её содержимое будут удалены без возможности восстановления.`
            : `Старая ссылка на доску «${action.board.title}» перестанет работать.`}</p>}
        <div>
          <button disabled={!!busyId} type="button" className="btn-secondary" onClick={() => setAction(null)}>Отмена</button>
          <button disabled={!!busyId || (action.kind === 'rename' && !newTitle.trim())} type="submit"
            className={action.kind === 'delete' ? 'btn-danger' : 'btn-primary'}>
            {busyId ? 'Подождите…' : action.kind === 'delete' ? 'Удалить' : action.kind === 'rename' ? 'Сохранить' : 'Обновить'}
          </button>
        </div>
      </form>}
    </dialog>
  </main>;
}
