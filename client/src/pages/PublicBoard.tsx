import { FilePreviews } from '../boardTools/Files';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, getErrorMessage } from '../api/client';
import type { BoardElement } from '../types';
import { Whiteboard } from '../components/Whiteboard';
import { Navigation, goToPage } from '../canvas/Navigation';
import { fit } from '../canvas/render';
import { useAuthStore } from '../store/auth';
import { state } from '../canvas/edit';
import { bounds } from '../drawing/bounds';
import { defaultSettings, settingsSchema } from '../workspace/settings';
import { BoardSearch } from '../boardTools/BoardSearch';
import { FlipCards, showFlipSide } from '../boardTools/FlipCards';
import { Search } from 'lucide-react';
import './Board.css';
import './BoardFeatures.css';

export default function PublicBoard() {
  const { token } = useParams();
  const account = useAuthStore((s) => s.user?.id);
  const [boardId, setBoardId] = useState('');
  const [search, setSearch] = useState(false);
  const [title, setTitle] = useState(''),
    [page, setPage] = useState(0),
    [error, setError] = useState('');
  useEffect(() => {
    if (account && token)
      void api
        .get('/workspace/public/' + encodeURIComponent(token), {
          params: { open: '1' },
        })
        .catch(() => {});
  }, [token, account]);
  useEffect(() => {
    let active = true,
      first = true;
    state().resetBoard();
    state().setTool('hand');
    setError('');
    const load = () =>
      void api
        .get('/workspace/public/' + encodeURIComponent(token ?? ''))
        .then((r) => {
          if (!active) return;
          const board = r.data.board;
          setBoardId(board.id);
          setTitle(board.title);
          setError('');
          const settings = settingsSchema.safeParse(board.settings);
          state().setElements(board.elements);
          {
            if (settings.success)
              state().applyOperations([{ type: 'settings', settings: settings.data }]);
            else if (first)
              state().applyOperations([{ type: 'settings', settings: defaultSettings }]);
            if (first) {
              const id = new URLSearchParams(location.search).get('frame');
              const frame = id
                ? board.elements.find(
                    (el: BoardElement) => el.id === id && el.widget?.kind === 'frame',
                  )
                : null;
              if (frame) state().setViewport(fit(bounds(frame)));
              first = false;
            }
          }
        })
        .catch((err) => {
          if (active) {
            state().setElements([]);
            setError(getErrorMessage(err));
          }
        });
    load();
    const timer = setInterval(load, 7000);
    return () => {
      active = false;
      clearInterval(timer);
      state().resetBoard();
    };
  }, [token]);
  if (error)
    return (
      <main className="board-message">
        <h1>Доска недоступна</h1>
        <p>{error}</p>
        <Link to="/login">Войти в ViNee</Link>
      </main>
    );
  if (!title) return <p className="board-message">Загрузка доски…</p>;
  return (
    <main className="board-container">
      <Whiteboard
        userId=""
        commit={() => false}
        sendCursor={() => {}}
        onPointerPosition={() => {}}
        onMenu={() => {}}
        selectingArea={false}
        onArea={() => {}}
      />
      <header className="board-topbar">
        <div className="board-titlebar">{title} · Просмотр</div>
        <div className="board-actions">
          <button
            className="icon-btn"
            aria-label="Поиск по доске"
            aria-expanded={search}
            onClick={() => setSearch(!search)}
          >
            <Search size={17} />
          </button>
        </div>
      </header>
      {search && (
        <BoardSearch
          note=""
          onClose={() => setSearch(false)}
          onChoose={(result) => {
            const el = state().elements.get(result.id);
            if (!el) return;
            if (result.side && el.widget?.kind === 'flip') showFlipSide(el.id, result.side);
            state().setViewport(fit(bounds(el)));
            state().setSelected(el.id);
            setSearch(false);
          }}
        />
      )}
      <FilePreviews boardId={boardId} invite={token} />
      <FlipCards userId="" commit={() => false} onHandled={() => {}} />
      <Navigation
        page={page}
        onPage={(i) => {
          setPage(i);
          goToPage(i);
        }}
      />
    </main>
  );
}
